// Envio de notificações push (Web Push) para os celulares/navegadores inscritos.
// Precisa das variáveis VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY no Railway.
const webpush = require('web-push');

const PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const SUBJECT = process.env.VAPID_SUBJECT || 'mailto:contato@tagcomunicacao.com.br';
const ativo = !!(PUBLIC_KEY && PRIVATE_KEY);

if (ativo) webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
else console.warn('Push desativado: defina VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY.');

// payload: { title, body, url, tag }
async function enviarPush(pool, usuarioIds, payload) {
  if (!ativo || !usuarioIds || !usuarioIds.length) return { enviados: 0 };
  const { rows } = await pool.query(
    'SELECT id, endpoint, p256dh, auth FROM push_inscricoes WHERE usuario_id = ANY($1::uuid[])',
    [usuarioIds]
  );
  let enviados = 0;
  await Promise.all(rows.map(async (r) => {
    try {
      await webpush.sendNotification(
        { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } },
        JSON.stringify(payload),
        { TTL: 60 * 60 * 24 * 3 }
      );
      enviados++;
    } catch (e) {
      // Inscrição expirada ou cancelada no aparelho: remove.
      if (e.statusCode === 404 || e.statusCode === 410) {
        await pool.query('DELETE FROM push_inscricoes WHERE id = $1', [r.id]).catch(() => {});
      } else {
        console.error('Falha ao enviar push:', e.statusCode || '', e.body || e.message);
      }
    }
  }));
  return { enviados };
}

// Push "por usuário" com mensagem por pessoa (ex.: {nome}); payloads = [{ usuarioId, payload }]
async function enviarPushIndividual(pool, itens) {
  let total = 0;
  for (const it of itens) {
    const r = await enviarPush(pool, [it.usuarioId], it.payload);
    total += r.enviados;
  }
  return { enviados: total };
}

module.exports = { ativo, PUBLIC_KEY, enviarPush, enviarPushIndividual };
