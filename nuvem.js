// Liga o site ao Supabase (dados e fotos) e ao Open-Meteo (previsão do tempo).
{
  const { url, key } = window.ROTEIRO_CFG;
  const CH = "roteiro-sul-codigo";
  const guarda = (v) => { try { v ? localStorage.setItem(CH, v) : localStorage.removeItem(CH); } catch {} };
  let codigo = "";
  const lerHash = () => {
    const h = location.hash.slice(1);
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(h)) return false;
    codigo = h; guarda(h);
    history.replaceState(null, "", location.pathname);
    return true;
  };
  if (!lerHash()) try { codigo = localStorage.getItem(CH) || ""; } catch {}
  addEventListener("hashchange", () => lerHash() && location.reload());

  async function rpc(fn, args) {
    const r = await fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: "POST", headers: { "Content-Type": "application/json", apikey: key },
      body: JSON.stringify({ p_codigo: codigo, ...args }),
    });
    if (!r.ok) {
      const e = new Error("rpc " + r.status);
      e.code = (await r.json().catch(() => ({}))).message;
      throw e;
    }
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  }

  // ---- dados: mesma interface que a página usa, atualizada a cada 6 s
  let docs = new Map(), bruto = null, aviso = null;
  const ouv = [];
  const snap = (p) => ({ id: p.split("/")[1], exists: docs.has(p), data: () => docs.get(p) });
  const lista = (c) => ({ docs: [...docs.keys()].filter((k) => k.startsWith(c + "/")).map(snap) });
  async function puxa() {
    const r = await rpc("roteiro_ler", {}), t = JSON.stringify(r);
    if (t === bruto) return;
    bruto = t; docs = new Map(Object.entries(r)); ouv.forEach((f) => f());
  }
  const ciclo = async () => {
    if (document.hidden) return;
    try { await puxa(); status(""); } catch { status("Sem conexão. Tentando de novo…"); }
  };
  const db = {
    doc: (p) => ({
      set: (d) => rpc("roteiro_salvar", { p_id: p, p_dados: d }),
      delete: () => rpc("roteiro_salvar", { p_id: p, p_dados: null }),
      onSnapshot: (f) => { const g = () => f(snap(p)); ouv.push(g); g(); },
    }),
    collection: (c) => ({
      get: async () => { await puxa(); return lista(c); },
      onSnapshot: (f) => { const g = () => f(lista(c)); ouv.push(g); g(); },
    }),
  };

  // ---- fotos
  const fotos = new Map(), VAZIO = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
  const segura = (t) => /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(t || "");
  function img(id, pronto) {
    if (!fotos.has(id)) {
      fotos.set(id, VAZIO);
      rpc("roteiro_foto_ler", { p_foto: id }).then((t) => { if (segura(t)) { fotos.set(id, t); pronto(); } })
        .catch(() => setTimeout(() => fotos.delete(id), 10000));
    }
    return fotos.get(id);
  }
  const assets = {
    async upload(f) {
      const b = await createImageBitmap(f);
      for (const [lado, q] of [[1200, .8], [1000, .7], [700, .6]]) {
        const k = Math.min(1, lado / Math.max(b.width, b.height)), c = document.createElement("canvas");
        c.width = Math.max(1, b.width * k); c.height = Math.max(1, b.height * k);
        const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
        x.drawImage(b, 0, 0, c.width, c.height);
        const t = c.toDataURL("image/jpeg", q);
        if (t.length > 690000) continue;
        const id = await rpc("roteiro_foto_salvar", { p_imagem: t });
        fotos.set(id, t); return { id };
      }
      throw new Error("grande");
    },
  };

  // ---- previsão ao vivo (16 dias)
  const cond = (c) => c <= 1 ? "sol" : c === 2 ? "parcial" : c <= 48 ? "nublado" : c >= 95 ? "temporal" : c >= 80 && c <= 82 ? "pancadas" : "chuva";
  async function clima() {
    const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=-26.9906&longitude=-48.6348&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&timezone=America%2FSao_Paulo&forecast_days=16");
    if (!r.ok) throw new Error("clima");
    const d = (await r.json()).daily;
    return {
      em: Date.now(), fonte: "Open-Meteo", url: "https://open-meteo.com/",
      dias: d.time.map((t, i) => ({ d: t, c: cond(d.weather_code[i]), min: d.temperature_2m_min[i], max: d.temperature_2m_max[i], p: d.precipitation_probability_max[i], mm: d.precipitation_sum[i] })),
    };
  }

  // ---- entrada, aviso de conexão e compartilhar
  const el = (id) => document.getElementById(id);
  const status = (t) => { el("rede").textContent = t; el("rede").hidden = !t; };
  function pedeCodigo(msg) {
    el("emsg").textContent = msg; el("entrar").hidden = false;
    document.querySelectorAll("body>header,body>section:not(#entrar),body>main").forEach((x) => (x.inert = true));
  }
  el("eform").onsubmit = (e) => {
    e.preventDefault();
    const c = el("ecod").value.trim().split("#").pop();
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(c)) { el("emsg").textContent = "Esse código não parece completo. Cole o link inteiro que você recebeu."; return; }
    codigo = c; guarda(c); location.reload();
  };
  el("comp").onclick = async () => {
    const link = location.origin + location.pathname + "#" + codigo, b = el("comp");
    try {
      if (navigator.share && matchMedia("(pointer:coarse)").matches) return await navigator.share({ title: document.title, url: link });
      await navigator.clipboard.writeText(link); b.textContent = "Link copiado";
    } catch (e) { if (e.name === "AbortError") return; b.textContent = "Não consegui copiar"; }
    setTimeout(() => (b.textContent = "Compartilhar"), 2500);
  };

  window.Roteiro = {
    img, assets, clima,
    async db() {
      const nunca = new Promise(() => {});
      if (!url) { pedeCodigo("O banco de dados ainda não foi configurado."); return nunca; }
      if (!codigo) { pedeCodigo("Cole o link que você recebeu para abrir o roteiro."); return nunca; }
      for (;;) {
        try { await puxa(); status(""); break; } catch (e) {
          if (e.code === "codigo_invalido") { guarda(""); pedeCodigo("Esse código não existe. Confira o link com quem te enviou."); return nunca; }
          status("Sem conexão. Tentando de novo…"); await new Promise((r) => setTimeout(r, 4000));
        }
      }
      el("comp").hidden = false;
      setInterval(ciclo, 6000);
      addEventListener("visibilitychange", ciclo);
      return db;
    },
  };
}
