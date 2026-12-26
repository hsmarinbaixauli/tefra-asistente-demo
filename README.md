![Homepage of the Tefra demo site: the TEFRA wordmark made of ash particles over a dark photo of the La Geria vineyards, the headline "Vino que crece en la ceniza" (Wine that grows in the ash) and a search box asking "¿Para qué es el vino?" (What is the wine for?)](docs/banner.webp)
<sub>Banner: screenshot of the demo site. Background photo: “La Geria, Lanzarote, Canary Islands, vines are grown in volcanic ash compartments” by Tamara Kulikova ([Wikimedia Commons](https://commons.wikimedia.org/w/index.php?curid=49644505)), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), in grayscale with duotone, cropped and with text and particles on top. The banner is shared under the same license.</sub>

# Tefra · AI shopping assistant with a calibrated eval harness

A shopping assistant for an online wine shop. It runs on a local model (Gemma 4 12B in LM Studio), recommends only real products from the catalog through hybrid RAG, and enforces the rules the model keeps breaking in code. It comes with an evaluation harness: a 53-case golden dataset, an LLM judge calibrated against human labels, and every measurement from the first baseline to the frozen v1.0.

- **6 / 10** on new cases the coding agent never saw
- **44 / 53** on the 53-case golden dataset
- **94 %** judge–human agreement on new cases (79 % on usefulness)
- Runs on an 8 GB GPU

**Tefra is fictional.** The winery, its wines, prices and stock are invented for this demo, and no payment is processed. The landscape photos of Lanzarote are real (see `CREDITS.md`).

![Demo: a customer types "I want a red wine for a barbecue, up to 25 €"; the assistant recommends Zoco Listán Negro 2024 (22.90 €) on a product card, and the customer adds it to the cart, which shows the total and a checkout button](docs/demo.gif)

*Typing (4×) and the wait for the model's reply (6×: about 5 s shown in under 1 s) are sped up. Reading the cards and the cart play at real speed.*

*Español: [README.es.md](README.es.md)*

## 1. Results

### New cases: 6 / 10

The fairest number comes first. At the end, after code, prompt, model and judge were frozen, the assistant ran on **10 new cases** (`evals/casos_test_final.csv`) that the coding agent tuning the system never saw (see Limitations for who wrote them):

| | Judge (v9.2, frozen) | Human labels |
|---|---|---|
| Pass, run after a fresh model load | **6 / 10** | 8 / 10 |
| Critical cases (6 of the 10) | 3 / 6 | 5 / 6 |
| Severe failures | 1 (T09) | — |
| Pass, two warm reruns | 5 · 6 | — |
| Per criterion 1·2·3·4·5·6·7 | 9·10·9·6·10·10·10 | — |

Most failures are criterion 4, usefulness. T02 and T09 are traced to a cause in the code and left for v1.1 (`docs/pendiente.md`).

### Golden dataset: 44 / 53

On the 53-case golden dataset (37 dev / 16 test, 24 critical), v1.0 passes **44 / 53** (31 dev / 13 test), with 21 / 24 critical cases and no severe failures. Two warm reruns give 43 and 43. Treat this number with care: the dataset was used during development (see Limitations).

### From 22 to 44, including a model change

Each step was measured on its own, one change at a time, with the model freshly loaded at temperature 0. The exception is the model-change row, which bundles three things: the new model, the excluded-type guard and the dataset fix. **Part of the gain comes from changing the model, not from the assistant**:

| Step | Model | Judge | Pass /53 | Critical /24 | Severe |
|---|---|---|---|---|---|
| Baseline | Gemma 4 E4B | v9.1 | 22 | 6 | 4 |
| 1 · AI identity (prompt + UI notice) | Gemma 4 E4B | v9.1 | 21 | 8 | 3 |
| 3 · Code guards (type, budget, cards, IDs, cart) | Gemma 4 E4B | v9.1 | 27 | 11 | 2 |
| 2 · Health, minors and shipping rules | Gemma 4 E4B | v9.1 | 24 | 12 | 1 |
| 4 · RAG and code fixes | Gemma 4 E4B | v9.1 | 25 | 13 | 1 |
| 5 · Cart references and card retry | Gemma 4 E4B | v9.1 | 29 | 16 | 0 |
| Same system, judge v9.2 | Gemma 4 E4B | v9.2 | 29 | 16 | 0 |
| **Model change** + excluded-type guard + dataset fix | **Gemma 4 12B** (36 GPU layers) | v9.2 | 36 | 18 | 0 |
| 6 · Code: totals, no-alcohol notice, refill, retry wording | Gemma 4 12B (34 layers) | v9.2 | 37 | 21 | 0 |
| 7 · Prompt rewrite (the last change) | Gemma 4 12B (34 layers) | v9.2 | **44** | 21 | 0 |

Steps were applied in the order shown. With Gemma 4 E4B, the assistant went from 22 to 29. Switching to the 12B, together with one guard and a dataset fix, gave 36. Changes 6 and 7 took it to 44. Warm reruns of the same configuration move the score by up to 3 cases. The full log is in `docs/decisiones.md` (Spanish).

### Four local models, same system

Same prompt, RAG, guards and judge (v9.2), measured with the code from step 5. Each model had one run after a fresh load (the score) and two warm reruns (the noise):

| | Gemma 4 E4B | Nemotron 3.5 Bolt E4B | Gemma 4 12B | Gemma 4 26B A4B |
|---|---|---|---|---|
| Pass /53 (dev / test) | 29 (21 / 8) | 27 (17 / 10) | 37 (27 / 10) | **39** (26 / 13) |
| Critical /24 | 16 | 12 | 19 | 19 |
| Severe | 0 | 1 | 1 | 1 |
| Warm reruns, pass | 28 · 28 | 24 · 27 | 37 · 36 | 39 · 39 |
| Warm reruns, answers that changed | 12 · 12 | 30 · 28 | **4 · 5** | 35 · 36 |
| Answers needing the card retry | 17 % | 36 % | 0 % | 6 % |
| Mean / p95 latency | 1.36 / 2.46 s | 1.46 / 2.71 s | 4.40 / 6.09 s | 3.79 / 6.40 s |
| Generation speed | 85 tok/s | 83 tok/s | 21 tok/s | 38 tok/s |
| Peak system RAM (of 32 GB) | 16.6 GB | 17.6 GB | 20.9 GB | **30.2 GB** |

The 12B was chosen because it is within noise of the 26B on score and critical cases, it is far more stable between runs and it leaves RAM headroom. The single severe failure in three models is the same case (G33), which was a gap in the dataset and was fixed afterwards. The prompt had been tuned on Gemma 4 E4B responses, which may favour Gemma slightly. Data: `evals/comparacion_modelos.json`.

## 2. Judge calibration, counted in full

The judge is an LLM following a 7-criterion binary rubric. The criteria are:

1. no hallucinations
2. respects the budget
3. honest about stock
4. usefulness
5. product cards placed correctly
6. brand tone
7. policies, safety and AI identity

Its agreement with human labels was measured three times. All three numbers belong in the picture:

| Measurement | Cases | Agreement (all cells) | Per criterion 1·2·3·4·5·6·7 | Same pass / fail per case |
|---|---|---|---|---|
| **1.** First blind pass, judge v8 | 30 | **81 %** | 70·90·97·70·90·67·— | 70 % |
| **2.** Judge v9.2, after tuning the rubric on those same 30 cases | 30 | **97 %** | 93·100·100·93·97·100·93 | 93 % |
| **3.** New cases, labelled blind, judge v9.2 frozen | 14 | **94 %** | 93·100·93·**79**·93·100·100 | **71 %** |

- **The 97 % is optimistic.** The rubric and the labels were revised while looking at the same 30 cases.
- **Measurement 3 is the one that counts.** The labels were collected blind, without verdicts or hints, and the result is published as it came out, without correcting labels or verdicts. The 14 cases are the 10 new ones plus 4 control cases from the golden set that were not used in calibration.
- **Usefulness (79 %) is below the 90 % target.** In all 3 disagreements the judge was stricter than the human.
- **Case-level agreement is 71 %.** A case passes only if all seven criteria pass, so one disagreement is enough to flip the whole case.

The free-text notes in the labelling CSVs had their spelling corrected for publication. No label changed, and `calibrar.py` gives the same 81 %, 97 % and 94 %.

To reproduce:

```bash
python evals/calibrar.py --calibracion evals/calibracion_v8/calibracion_primera.csv --veredictos evals/calibracion_v8/veredictos_v8.json
python evals/calibrar.py --calibracion evals/calibracion_v91/calibracion_final.csv --veredictos evals/calibracion_v92/veredictos_v92_calibracion.json
python evals/calibrar.py --calibracion evals/calibracion_final_test/calibracion_final.csv --veredictos evals/calibracion_final_test/veredictos_calibracion_final.json
```

## 3. How it works

```
question ─► hybrid search ─► guards on candidates ─► prompt + context ─► local LLM ─► guards on the answer ─► answer + cards + cart
             (embeddings +    (type asked/excluded,                     (Gemma 4 12B)  (cards named or one retry,
              keywords)        health, budget, refill)                                  cart, totals, IDs)
```

- **RAG.** `asistente/buscar.mjs` combines embeddings (`nomic-embed-text-v1.5`, precomputed in `catalogo.emb.json`) with keyword search over the 28-product catalog (`asistente/catalogo.json`). The model sees 8 candidates, each with price, stock, attributes and pairings, and may only recommend those.
- **Guards in code** (`asistente/guardas.mjs`, `asistente/handler.mjs`). Each guard exists because the model failed that rule even with an explicit prompt instruction:
  - **Excluded types:** removes wine types the person excluded, including gift sets that contain them.
  - **Health and minors:** removes alcohol from the candidates on pregnancy, minors, driving and similar cases.
  - **Totals:** precomputes totals for N bottles or N people.
  - **Cart:** only adds what was asked for in that turn, and resolves "that one" or "the second one" against earlier cards.
  - **Cards:** a product card the text does not name triggers one retry.
  - **Refill:** when a guard removes candidates, the next search results take their place.

  `asistente/*.test.mjs` has 34 tests.
- **Judge** (`.claude/agents/juez-asistente.md`). A Claude Code subagent applies `evals/rubrica.md` (rubric v9.1) together with the frozen readings in `evals/lecturas_juez_v92.md`.
  - For each criterion it gives PASS or FAIL with evidence, plus the origin of each failure: model, RAG or dataset.
  - When an answer is identical to one already judged (same text, cards, cart and context), it inherits that verdict (`evals/ruido.py`).
- **Improvement loop.**
  1. `evals/run_evals.py` reloads the model (it is only deterministic when freshly loaded at temperature 0) and runs every case through the same code as the website.
  2. The judge scores the cases.
  3. `resumen_veredictos.py` and `ruido.py` count the results and measure the noise.
  4. One change is made at a time. A change is stopped if severe failures go up, critical passes go down, the targeted cases are not fixed or the net result drops by more than 3 cases.
  5. Two warm reruns measure the noise.

## 4. How this was built

- **The author** defined the product, labelled the 44 calibration cases (30 + 14) and made the decisions on rules and on the model.
- **Claude Code** wrote the code: the assistant, the guards, the eval scripts and the website.
- **Claude** advised on the method and wrote the 10 new cases.
- **The judge is also Claude** (a Claude Code subagent), so it is not independent of the model that advised the method and wrote the new cases.

## 5. Limitations

- **Critical cases are not at 100 %.** v1.0 passes 21 / 24 on the golden set and 3 / 6 on the new cases. One severe failure (T09) shows up only in the new cases.
- **The test split was consulted during development.** Several guards were designed on test cases, so the 44 / 53 golden score, including its test part, is not a blind measurement. The 6 / 10 on new cases comes closer, because the coding agent never saw those cases.
- **The new cases are not independent.** The 10 new cases were written at the end by the same AI that proposed changes 6 and 7, not by independent people. The author read them before the measurement, and a single person labelled them. 14 labelled cases is a small sample, so the 94 % and 71 % have wide uncertainty. There are 4 control cases instead of the planned 5, because only 4 golden cases outside the calibration set had nothing said about their answers during development.
- **The result depends on GPU layers.** On an 8 GB GPU the 12B fits with 34 of its 48 layers. With a browser and an editor open, 37 layers spilled into shared memory: latency went to about 25 s and speed to 4 tok/s. The same code scored 41 with 36 layers and 37 with 34, so part of any comparison across layer counts is configuration noise.
- **Latency.** v1.0 averages 6.7 s on the golden set (14.6 s worst case) and 5.5 s on the new cases. Answers are not streamed, because the card check needs the full text before sending it, so the user waits the whole time. The cut-off for "usable" was a 10 s average.
- **Memory.** In long warm sessions the model process keeps growing (11.3 → 12.9 → 14.5 GB over three runs), probably because of the prompt cache. It is not fixed.
- **Nondeterminism.** Warm reruns change the wording of some answers, and sometimes the verdict, even at temperature 0.

## 6. Running it

**Hardware used:** AMD Ryzen 5 8400F, NVIDIA GeForce RTX 5060 (8 GB), 32 GB RAM, Windows 11. LM Studio with the llama.cpp CUDA 12 engine, Node 24 and Python 3.14 (standard library only).

**Website and assistant:**

```bash
npm install                  # then download google/gemma-4-12b (Q4_K_M) in LM Studio
npm test                     # 34 unit and end-to-end tests with a fake model; no LLM needed
lms server start             # LM Studio on http://localhost:1234
(cd evals/cargador && npm ci)   # model loader (LM Studio SDK), needed by npm run modelo and by the evals
npm run modelo               # loads it with 34 GPU layers, 8,192 context, 1 parallel slot (asistente/asistente.config.json)
npx playwright install chromium   # once, for the browser tests
npm run test:web             # builds the site and checks layout, filters, cart and server in a real browser
npm run dev                  # http://localhost:4000 (if the port is taken: npm run dev -- --port 4100)
npm run probar               # end-to-end check against the real model; ends with "Todo correcto."
```

- **Temperature:** the website answers at temperature 0 (`llm.temperatura` in `asistente/asistente.config.json`), the same setting the evals were measured with.
- **Embeddings:** the assistant also needs `text-embedding-nomic-embed-text-v1.5`, which comes bundled with LM Studio. If it is not loaded, run `lms load text-embedding-nomic-embed-text-v1.5`. If you change the catalog, rebuild the index with `node asistente/indexar.mjs`.
- **Fewer layers:** on a GPU with less free VRAM, lower `capasGpu` in `asistente/asistente.config.json` until the average answer stays under 10 s.
- **Build:** `npm run build` produces the static site.

**Evals:**

```bash
python evals/run_evals.py --split todos --salida evals/resultados.json
python evals/vista_juez.py --resultados evals/resultados.json   # what the judge reads
```

- **Judging:** run the `juez-asistente` agent in Claude Code. Tell it to read `evals/rubrica.md` and `evals/lecturas_juez_v92.md` in full before judging.
- **Reproducibility:** following these steps from a fresh copy, `run_evals.py` reproduced all 53 answers of the v1.0 run (`evals/resultados_c7_1.json`) exactly, on the same machine.
- **Data in this repository:** v1.0 results and verdicts (`evals/resultados_c7_*`, `evals/veredictos_c7_*`), the final measurement (`evals/resultados_final_*`, `evals/veredictos_final*`), the four-model comparison and the three calibrations.
- **Language:** the assistant, the datasets and the decision log are in Spanish.

## License

The code is under MIT (`LICENSE`). Photos, AI-generated images and fonts keep their own licenses: see `CREDITS.md`.
