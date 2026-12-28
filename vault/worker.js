// ORANGE PHONE EDIT: the door to the song vault in R2. Only the radio server knows the password.
const same = async (a, b) => { const h = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); const [x, y] = await Promise.all([h(a), h(b)]); let d = 0; for (let i = 0; i < 32; i++) d |= x[i] ^ y[i]; return !d; };
export default {
  async fetch(req, env) {
    if (!env.TOKEN || !await same(req.headers.get('authorization') || '', 'Bearer ' + env.TOKEN)) return new Response('No', { status: 401 });
    let key; try { key = decodeURIComponent(new URL(req.url).pathname.slice(1)); } catch {} if (!key || !/^(song|stems)\/.{1,200}$/.test(key)) return new Response('Not here', { status: 404 });
    if (req.method === 'PUT') { const md5 = req.headers.get('x-md5') || ''; if (!/^[0-9a-f]{32}$/.test(md5)) return new Response('Needs its md5', { status: 400 }); try { const o = await env.VAULT.put(key, req.body, { md5 }); return new Response(`${o.size} ${md5}`); } catch (e) { return new Response('Not kept: ' + e.message, { status: 422 }); } }
    if (req.method === 'GET') { const o = await env.VAULT.get(key); return o ? new Response(o.body, { headers: { 'content-length': o.size, 'cache-control': 'no-store' } }) : new Response('Gone', { status: 404 }); }
    if (req.method === 'DELETE') { await env.VAULT.delete(key); return new Response('ok'); }
    return new Response('No', { status: 405 });
  },
};
