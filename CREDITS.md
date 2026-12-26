# Credits and licenses

The **code** in this repository is under the MIT license (`LICENSE`). The images and fonts below keep their own licenses and are **not** covered by the MIT license.

## Photographs (Wikimedia Commons)

Real photos of Lanzarote, not of any winery. Each file in `public/assets/fotos/` was checked byte for byte against its download from Wikimedia Commons. The web shows them in grayscale with a CSS duotone. The same credits appear in the site footer.

| Files | Work | Author | License | Source |
|---|---|---|---|---|
| `public/assets/fotos/campo-zocos-*` | La Geria, Lanzarote, Canary Islands, vines are grown in volcanic ash compartments | Tamara Kulikova | CC BY-SA 4.0 | https://commons.wikimedia.org/w/index.php?curid=49644505 |
| `public/assets/fotos/timanfaya-*` | Timanfaya National Park landscape | MiljenkoSuljic | CC BY-SA 4.0 | https://commons.wikimedia.org/wiki/File:Timanfaya_National_Park_landscape.jpg |
| `public/assets/fotos/hoyo-cepa-*` | Lanzarote's Vineyards (3140621703) | Paul Stephenson | CC BY 2.0 | https://commons.wikimedia.org/w/index.php?curid=57204939 |
| `public/assets/fotos/zoco-detalle-*` | Lanzarote's Vineyard region - La Geria (8350159021) | Paul Stephenson | CC BY 2.0 | https://commons.wikimedia.org/w/index.php?curid=57204828 |
| `public/assets/fotos/geria-atardecer-*` | December Vines Colors La Geria | pictures Jettcom | CC BY 3.0 | https://commons.wikimedia.org/w/index.php?curid=56473186 |
| `public/assets/fotos/montanas-niebla-*` | Montañas del Fuego - Timanfaya national park on a foggy rainy day - Lanzarote - 05 | Norbert Nagel | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Montanas_del_Fuego_-_Timanfaya_national_park_on_a_foggy_rainy_day_-_Lanzarote_-_05.jpg |

Derived files, shared under the license of their source photo:

- The grayscale and resized versions above.
- `public/assets/botellas/exp-vi.webp`: colour crop of the Kulikova photo, CC BY-SA 4.0.
- `public/assets/botellas/exp-at.webp`: colour crop of the MiljenkoSuljic photo, CC BY-SA 4.0.
- `public/assets/botellas/exp-ve.webp`: colour crop of a Paul Stephenson photo, CC BY 2.0.
- `public/og.jpg`: a screenshot of the hero, which includes the Kulikova photo, CC BY-SA 4.0.
- `docs/banner.webp`: a screenshot of the hero for the README, which includes the Kulikova photo (grayscale with duotone, cropped, with the page's text and particles on top), CC BY-SA 4.0.

## AI-generated images

These images were generated with Google Gemini (Nano Banana) for this demo. They show **fictional products**, not real ones:

- the bottles, gift sets and accessories in `public/assets/botellas/` (except `exp-*.webp`);
- `public/assets/botellas/clu-ce.webp`, a composite of three generated bottles;
- the lying bottles in `public/assets/top/`.

The site footer labels them as AI-generated.

## Made with code

`public/favicon.svg`, the WebGL ash particles (`src/fx/`) and the SVG schematics are part of the code (MIT).

## Fonts

Anybody and Archivo are installed from npm (`@fontsource-variable/*`) and bundled at build time. Climate Crisis ships in `src/fuentes/`, cut down to the four digits of “1730” (license next to it). All three are under the SIL Open Font License 1.1:

| Font | Package | Copyright |
|---|---|---|
| Anybody | `@fontsource-variable/anybody` | The Anybody Project Authors |
| Archivo | `@fontsource-variable/archivo` | The Archivo Project Authors |
| Climate Crisis | `src/fuentes/climate-crisis-1730.woff2` | The Climate Crisis Project Authors |

## Libraries

They are installed from npm and not copied into this repository:

- **GSAP 3.15:** GSAP Standard "no charge" license, https://gsap.com/standard-license. Free to use, including commercially, but it is not an open-source license.
- **Lenis:** MIT.
- **OpenTelemetry JS packages:** Apache-2.0. They are optional and only used for tracing.
- **@lmstudio/sdk:** used only by the eval model loader (`evals/cargador`). MIT.
