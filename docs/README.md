# Lemris pro web

**[Hrát Lemris v prohlížeči](https://reimagined64.github.io/lemris/)**

Hra se přizpůsobí velikosti okna. Tlačítko **⛶** pod herní plochou přepíná celou obrazovku. Klávesou **Esc** se z ní vrátíš do okna.

Plynulé animace jsou zapnuté při otevření hry. Pro méně pohybu je k dispozici [verze bez mezisnímků](https://reimagined64.github.io/lemris/?animace=0).

Webový přepis hry Lemris od Jana „Cajti“ Zeithamla používá TypeScript a Canvas 2D. Obsahuje původní režimy KILLMODE Off a On i režim Mix se zelenými a červenými lumíky.

## Vývoj a sestavení

Nainstaluj Node.js 20 a v kořenovém adresáři spusť `npm ci`. Příkaz `npm run dev` spustí vývojový server a vypíše adresu hry.

| Příkaz | Výsledek |
|---|---|
| `npm test` | Regresní testy herních pravidel, časování, skóre a obnovy partie |
| `npm run build` | Kontrola typů a produkční web v adresáři `dist/` |
| `npm run test:motion` | Porovnání mezisnímků v sestavené hře pomocí místní instalace Google Chrome |
| `npm run preview` | Místní náhled produkčního sestavení |
| `npm run build:offline` | Archiv `Lemris-offline.zip` se samostatně hratelným `index.html` |

Pro sestavení ZIPu je potřeba také Python 3 dostupný příkazem `python` ve Windows nebo `python3` na Linuxu a macOS. K hraní rozbaleného ZIPu stačí prohlížeč.

Herní pravidla a simulační hodiny jsou v [src/game.ts](../src/game.ts), vykreslení v [src/render.ts](../src/render.ts) a ovládání a ukládání v [src/main.ts](../src/main.ts).
