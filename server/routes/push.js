const express = require('express');
const push = require('../push');

module.exports = function (pool, requireAuth, requireAdmin) {
  const router = express.Router();

  router.get('/chave', (req, res) => {
    res.json({ ativo: push.ativo, chavePublica: push.PUBLIC_KEY });
  });

  router.post('/inscrever', requireAuth, async (req, res) => {
    const s = req.body && req.body.subscription;
    if (!s || !s.endpoint || !s.keys || !s.keys.p256dh || !s.keys.auth) {
      return res.status(400).json({ erro: 'Inscrição inválida.' });
    }
    await pool.query(
      `INSERT INTO push_inscricoes (usuario_id, endpoint, p256dh, auth) VALUES ($1,$2,$3,$4)
       ON CONFLICT (endpoint) DO UPDATE SET usuario_id = EXCLUDED.usuario_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
      [req.user.id, s.endpoint, s.keys.p256dh, s.keys.auth]
    );
    res.json({ ok: true });
  });

  router.post('/cancelar', requireAuth, async (req, res) => {
    const endpoint = req.body && req.body.endpoint;
    if (endpoint) await pool.query('DELETE FROM push_inscricoes WHERE endpoint = $1 AND usuario_id = $2', [endpoint, req.user.id]);
    res.json({ ok: true });
  });

  // Teste: manda um push só para os aparelhos do próprio usuário
  router.post('/teste', requireAuth, async (req, res) => {
    const primeiro = String(req.user.nome || '').trim().split(/\s+/)[0] || '';
    const r = await push.enviarPush(pool, [req.user.id], {
      title: 'Visitas TAG', body: (primeiro ? primeiro + ', ' : '') + 'as notificações estão funcionando! 🎉', url: '/', tag: 'teste'
    });
    const c = await pool.query('SELECT COUNT(*)::int AS c FROM push_inscricoes WHERE usuario_id = $1', [req.user.id]);
    res.json({ ok: true, aparelhos: c.rows[0].c, enviados: r.enviados });
  });

  // Quantas pessoas ativaram as notificações (para o admin saber o alcance)
  router.get('/alcance', requireAuth, requireAdmin, async (req, res) => {
    const { rows } = await pool.query(
      `SELECT u.perfil, COUNT(DISTINCT u.id)::int AS usuarios, COUNT(DISTINCT p.usuario_id)::int AS com_push
       FROM usuarios u LEFT JOIN push_inscricoes p ON p.usuario_id = u.id
       WHERE u.ativo = true GROUP BY u.perfil`
    );
    const out = { colaborador: { usuarios: 0, comPush: 0 }, admin: { usuarios: 0, comPush: 0 } };
    rows.forEach((r) => { out[r.perfil] = { usuarios: r.usuarios, comPush: r.com_push }; });
    res.json(out);
  });

  // Aviso do admin para a equipe. "{nome}" vira o primeiro nome de cada pessoa.
  router.post('/aviso', requireAuth, requireAdmin, async (req, res) => {
    const mensagem = String((req.body && req.body.mensagem) || '').trim();
    const titulo = String((req.body && req.body.titulo) || 'Visitas TAG').trim().slice(0, 60) || 'Visitas TAG';
    const para = (req.body && req.body.para) === 'todos' ? 'todos' : 'colaboradores';
    if (!mensagem) return res.status(400).json({ erro: 'Escreva a mensagem.' });
    if (mensagem.length > 240) return res.status(400).json({ erro: 'Mensagem muito longa (máx. 240 caracteres).' });

    const filtro = para === 'todos' ? '' : "AND perfil = 'colaborador'";
    const { rows: usuarios } = await pool.query(`SELECT id, nome FROM usuarios WHERE ativo = true ${filtro}`);
    const itens = usuarios.map((u) => {
      const primeiro = String(u.nome || '').trim().split(/\s+/)[0] || '';
      const texto = mensagem.replace(/\{\s*nome\s*\}/gi, primeiro);
      return { usuarioId: u.id, texto };
    });
    for (const it of itens) {
      await pool.query(
        'INSERT INTO notificacoes (usuario_id, tipo, visita_id, mensagem) VALUES ($1,$2,NULL,$3)',
        [it.usuarioId, 'aviso', it.texto]
      );
    }
    const r = await push.enviarPushIndividual(pool, itens.map((it) => ({
      usuarioId: it.usuarioId, payload: { title: titulo, body: it.texto, url: '/', tag: 'aviso-' + Date.now() }
    })));
    const comPush = await pool.query('SELECT COUNT(DISTINCT usuario_id)::int AS c FROM push_inscricoes WHERE usuario_id = ANY($1::uuid[])', [itens.map((i) => i.usuarioId)]);
    res.json({ ok: true, pessoas: itens.length, pessoasComPush: comPush.rows[0].c, pushEnviados: r.enviados });
  });

  return router;
};
