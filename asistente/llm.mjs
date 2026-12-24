// Cliente mínimo para un modelo local con API compatible con OpenAI (LM Studio, Ollama, llama.cpp, vLLM).
// Sin dependencias (las trazas de trazas.mjs son opcionales). Detecta el modelo de chat y el de embeddings si no se fijan en la configuración.
//
// Configuración (asistente.config.json → "llm", o variables de entorno):
//   url             ASISTENTE_LLM_URL      por defecto http://localhost:1234/v1 (LM Studio). Ollama: http://localhost:11434/v1
//   modelo          ASISTENTE_MODELO       por defecto el primero que contenga gemma o nemotron, o cualquier modelo de chat
//   modeloEmbed     ASISTENTE_EMBED        por defecto el primero que contenga "embed"
//
// Cada llamada deja un tramo en Phoenix (trazas.mjs) si las trazas están activas: LLM con los mensajes exactos
// enviados y el texto generado, y EMBEDDING con el texto embebido.
import { abrirTramo, atributosMensajes } from './trazas.mjs';

export function crearLLM(cfg = {}) {
  const url = (process.env.ASISTENTE_LLM_URL || cfg.url || 'http://localhost:1234/v1').replace(/\/$/, '');
  const fijo = process.env.ASISTENTE_MODELO || cfg.modelo || null;
  const fijoEmbed = process.env.ASISTENTE_EMBED || cfg.modeloEmbed || null;
  let modelo = fijo, modeloEmbed = fijoEmbed, disponible = false, comprobado = 0;

  async function estado(forzar = false) {
    if (!forzar && Date.now() - comprobado < 15000) return { disponible, modelo, modeloEmbed, url };
    comprobado = Date.now();
    try {
      const r = await fetch(`${url}/models`, { signal: AbortSignal.timeout(2500) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const ids = ((await r.json()).data || []).map((m) => m.id);
      const chat = ids.filter((id) => !/embed/i.test(id));
      if (!fijo) modelo = chat.find((id) => /gemma|nemotron/i.test(id)) || chat[0] || null;
      if (!fijoEmbed) modeloEmbed = ids.find((id) => /embed/i.test(id)) || null;
      disponible = Boolean(modelo);
    } catch {
      disponible = false;
    }
    return { disponible, modelo, modeloEmbed, url };
  }

  // Devuelve eventos { tipo: 'texto', d } y { tipo: 'razonamiento' } mientras el modelo genera.
  // razonamiento: 'none' (por defecto en el asistente) evita que Gemma 4 o Nemotron "piensen" varios segundos antes
  // de contestar; null lo deja como lo tenga configurado el modelo.
  async function* charlar(messages, { signal, maxTokens = 700, temperatura = 0.4, razonamiento = null } = {}) {
    if (!modelo) await estado(true);
    if (!modelo) throw new Error(`No hay modelo de chat disponible en ${url}`);
    const parametros = { max_tokens: maxTokens, temperature: temperatura, ...(razonamiento ? { reasoning_effort: razonamiento } : {}) };
    const tramo = abrirTramo('llm', 'LLM', {
      'llm.model_name': modelo, 'llm.provider': 'local', 'llm.invocation_parameters': parametros,
      'input.value': messages.at(-1)?.content, 'input.mime_type': 'text/plain',
      ...atributosMensajes('llm.input_messages', messages),
    });
    const t0 = Date.now();
    let salida = '', primero = null, razono = false, uso = null, fin = null;
    try {
      const r = await fetch(`${url}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: modelo, messages, stream: true, stream_options: { include_usage: true }, ...parametros }),
        signal,
      });
      if (!r.ok) throw new Error(`El modelo respondió ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const dec = new TextDecoder();
      let buf = '';
      for await (const trozo of r.body) {
        buf += dec.decode(trozo, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const linea = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!linea.startsWith('data:')) continue;
          const datos = linea.slice(5).trim();
          if (datos === '[DONE]') { yield { tipo: 'uso', uso, msPrimerToken: primero, msTotal: Date.now() - t0 }; return; }
          let j;
          try { j = JSON.parse(datos); } catch { continue; }
          if (j.usage) uso = j.usage;
          fin = j.choices?.[0]?.finish_reason || fin;
          const d = j.choices?.[0]?.delta || {};
          if (d.reasoning_content || d.reasoning) { razono = true; yield { tipo: 'razonamiento' }; }
          if (d.content) { primero ??= Date.now() - t0; salida += d.content; yield { tipo: 'texto', d: d.content }; }
        }
      }
    } catch (e) {
      if (!signal?.aborted) tramo.error(e);
      throw e;
    } finally {
      tramo.set({
        'output.value': salida, 'output.mime_type': 'text/plain',
        ...atributosMensajes('llm.output_messages', [{ role: 'assistant', content: salida }]),
        ...(uso ? { 'llm.token_count.prompt': uso.prompt_tokens, 'llm.token_count.completion': uso.completion_tokens, 'llm.token_count.total': uso.total_tokens } : {}),
        metadata: { ms_primer_token: primero, ms_total: Date.now() - t0, razonamiento_visible: razono, finish_reason: fin, abortado: Boolean(signal?.aborted) },
      });
      tramo.fin();
    }
  }

  async function embeber(textos, { signal, modeloForzado } = {}) {
    if (!modeloForzado && !modeloEmbed) await estado(true);
    const m = modeloForzado || modeloEmbed;
    // Solo se traza la consulta (1 texto); la indexación del catálogo entero no ensucia Phoenix.
    const tramo = textos.length === 1 ? abrirTramo('embeber', 'EMBEDDING', { 'embedding.model_name': m, 'embedding.embeddings.0.embedding.text': textos[0] }) : null;
    try {
      const r = await fetch(`${url}/embeddings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: m, input: textos }),
        signal,
      });
      if (!r.ok) throw new Error(`Embeddings ${r.status}: ${(await r.text()).slice(0, 300)}`);
      return (await r.json()).data.sort((a, b) => a.index - b.index).map((x) => x.embedding);
    } catch (e) {
      tramo?.error(e);
      throw e;
    } finally {
      tramo?.fin();
    }
  }

  return { url, estado, charlar, embeber };
}
