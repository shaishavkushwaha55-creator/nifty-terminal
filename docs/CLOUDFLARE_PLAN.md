# Cloudflare plan: competition ka live market tez karna (23 Dec 2026)

**Haalat (0.49.0, 23 Dec 2026): code taiyaar hai aur test ho chuka hai. Kahin bhi chalu nahi hai.** Aapki haan 23 Dec, 19:43 ko mili. Aage teen kadam bache hain, har ek aapki haan se:
1. Google par server version 13 (login ka ticket Google hi deta hai).
2. Aapke Cloudflare account par GitHub repo jodna (steps neeche).
3. Master Control → Live server → Connect. Phir ek test competition, asli internet par naap. Uske baad hi naye competition wahan.

**Ab tak kya naapa (Fact, Cloudflare ka apna program hamare computer par, internet ka time isme nahi):** click se position screen par 34 se 40 millisecond (PC aur phone). 30 players, ek minute mein 598 order: aadhe fill 2.6 millisecond, 95% 5.7, sabse lamba 12.9. Har player ko 6.9 KB per second. Server restart: 0.1 second, wahi players, trades, positions. Server band ho to screen 1 second mein bolti hai, wapas aate hi khud jud jaati hai, position wahi.

## Ek nazar mein
| | Abhi (Google) | Cloudflare ke baad |
|---|---|---|
| Order bhejne se fill dikhne tak | Fact: Google ke andar hi aadhe jawab 1.8 second tak, 20 mein se 1 jawab 3.2 second se zyada | Inference: 0.3 second ke andar (server 0.01 second, baaki internet) |
| Price screen par | har 2.5 second | har 0.2 second |
| Login, accounts, Drive, SIM, Journal | Google | Google, koi badlav nahi |
| Kharcha | ₹0 | ₹0 (free plan) |

## Kya naapa (Fact)
- **Google, 23 Dec, 15:04 se 15:06**, December Cup chalte hue: 111 second mein 127 request. Aadhe jawab 1.81 second tak, 95% 3.22 second tak, sabse lamba 5.76 second. Isme internet ka time shaamil nahi hai.
- **Prototype**: Cloudflare ka apna program (workerd), hamare computer par, hamara hi market code bina badle. 30 players, 1 minute mein 598 order: fill screen par 2.4 millisecond mein (95%: 5, sabse lamba 11.4). 302 mein se ek bhi tick late nahi. Internet ka time isme nahi hai.
- **3 market aur 30 players ek saath**: memory 4.7 MB (limit 128 MB), ek CPU core ka 0.1%.

## Kaise chalega
1. Aap MAARG kholte ho aur Google se login karte ho, jaise abhi.
2. Google aapko ek ticket deta hai. Woh ek hi baar chalta hai, 2 minute ke liye.
3. Website us ticket se Cloudflare server se judti hai. Ticket par Google ki muhar hoti hai (HMAC-SHA-256); nakli ya purana ticket andar nahi aata.
4. Market Cloudflare par chalta hai. Order seedha wahan jaata hai, fill usi pal wapas aata hai.
5. Khatam hone par ranking aur trades Past competitions aur Journal mein, jaise abhi.

## Free plan ki limit (developers.cloudflare.com, Dec 2026)
| Cheez | Limit ek din mein | Hamari zaroorat |
|---|---|---|
| Server chalne ka time | 13,000 GB-second | 11,059 (3 market, poore 24 ghante) |
| Request (20 message = 1 request) | 1,00,000 | 30 players, har 10 second mein ek order, 6.5 ghante: 3,510 |
| Likhne wali rows | 1,00,000 | 25,920 (safe copy har 10 second) + 1 har order |
| Jagah | 5 GB | ek market 0.3 MB |

Limit har din 05:30 baje (IST) nayi hoti hai. Khatam ho jaaye to server tab tak ruk jaata hai; positions aur paisa bacha rehta hai. Paid plan 5 dollar mahina hai, sirf tab jab zaroorat pade.

## Security
- Koi password, key ya secret website, GitHub ya Drive ki public file mein nahi. Ticket ke alawa kuch nahi jaata.
- Cloudflare par players ka email ya password kabhi nahi jaata: sirf naam, ID aur role.
- Market ka chhupa hua seed sirf server ke andar, jaise abhi.

## Aapka kaam (ek baar)
1. `dash.cloudflare.com` par apna free account banao. Password aap khud daaloge; mujhe kabhi mat bhejna. Card maange to ruk jaao aur mujhe batao.
2. **Workers & Pages** → **Create application** → **GitHub** → GitHub ka login → "Only select repositories" → `nifty-terminal` → Install.
3. Repo chuno. Name: `maarg-live` (bilkul yahi, warna build ruk jaata hai). Build command: khaali. Deploy command: `npx wrangler deploy`. Root directory: jaisa hai waisa. → **Save and Deploy**.
4. Pehli baar ek naam maangega (workers.dev subdomain): jo chaho, jaise `shaishav`. Address banega: `https://maarg-live.<naam>.workers.dev`. Ye address secret nahi hai.
5. Settings → Build → **Build watch paths**: `cloud/*` aur `wrangler.jsonc`. Isse website ka har update live server ko restart nahi karega.
6. MAARG → Master Control → **Live server** → address daalo → **Connect**. Key dono server aapas mein banate hain; wo na aapko dikhti hai na mujhe.

## Mera kaam, isi order mein; har step ke baad test
1. Server: market, login ticket, save, restart ke baad wahi market. Test: wahi 30 player, internet tootna, server restart.
2. Website: naye competition Cloudflare par, purane Google par. Cloudflare band ho to saaf message, order kabhi chupchaap nahi khota.
3. Ek test competition aapke saath, asli internet par naap. Uske baad hi naye competition ke liye chalu.

**December Cup Google par hi khatam hoga.** Chalta hua competition kabhi shift nahi karenge. Dono server ek saath chalte hain: Google par 3 aur live server par 3 competition tak, sab ek hi list mein, live server wale par "live server" likha hai.

## Kya galat ho sakta hai
- Ek aur service par nirbhar rahenge. Cloudflare band to live market band; SIM, Journal aur Drive chalte rahenge.
- Free limit badal sakti hai. Tab paid plan ya wapas Google.
- Website naye competition ke liye dono raaste jaanti hai, isliye wapas jaana ek setting hai (Master Control → Live server → Google).
- Har ghante live market ki ek copy Google mein bhi jaati hai. Cloudflare account kho jaaye to zyada se zyada ek ghante ka khel jaata hai.

## Zerodha Kite (REAL) ke liye kya matlab
- **Fact** (Zerodha support): 1 April 2026 se API se order bhejne ke liye fixed (static) IP zaroori hai. Live price aur positions kisi bhi IP se chalte hain.
- **Inference**: REAL ka live data isi Cloudflare server se aa sakta hai, aur Kite ki key wahan band rahegi. REAL ke order ke liye fixed IP alag se chahiye hoga; Cloudflare ke free plan mein woh nahi milta. Iska faisla Kite subscription ke time.

Code: `src/live/` (server), `src/core/live/` (website ki line), `cloud/worker.js` (Cloudflare yahi file chalata hai, `npm run build:live` banata hai), `wrangler.jsonc`. Prototype: `lab/cloudflare/`.
