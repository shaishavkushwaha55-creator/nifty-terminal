# Multiplayer: technical review (22 Dec 2026)

Yeh review code likhne se pehle ka hai. Sawaal ek hi tha: paisa, price, liquidity, roles aur bots ek hi market ki tarah saath chalenge ya nahi.

Nishaan: **[F]** fact (naapa hua ya source ke saath), **[I]** inference, **[S]** suggestion (badal sakte hain).

## 1. Nateeja

- Ban sakta hai, aur ek hi market ban sakta hai. Zaroori sharten do hain: ek band hisaab (har rupaya kisi ke khaate se nikle aur kisi ke khaate mein jaye) aur ek chalta hua engine server par.
- Aaj ka MULTI in dono mein se koi nahi karta. **[F]** Aaj din ka poora market server par pehle se ban jata hai (film ki tarah) aur sab wahi dekhte hain. Kisi player ke trade se price nahi hilta.
- Isliye naya competition ek nayi neev par banega. 22 Dec ko shuru hua competition apni purani neev par hi poora hoga.

## 2. Aaj ka engine kya jhel sakta hai (naapa hua, 6 din ka test) [F]

| Cheez | Number |
|---|---|
| Ek 3-second step ka kharch | 0.022 ms |
| Volume | 90 lot/minute (median), 36,101 lot/din |
| Spread | 1 point |
| Book mein maal | 5 point ke andar 55 lot, 20 point ke andar 316 lot |
| Market order ka asar turant | 10 lot +2.2, 50 lot +5.3, 100 lot +7.8, 250 lot +12.5, 500 lot +14.8 point |
| 5 minute baad | 100 lot +12, 250 lot +30, 500 lot +46 point; 30 minute mein zyada tar khatam |
| Bots ke futures ka jod | hamesha 0 (jo ek jeeta, doosra haara) |

Matlab: ek retail player (1–2 lot) market ko chhoota bhi nahi, 100+ lot wala sach mein hilata hai. Price ko alag se dhakka dene ki zaroorat nahi.

## 3. Paisa kaise ghoomega

```
Retail player  --premium-->  Option Market Maker  --hedge (futures)-->  NIFTY order book
Institutional player  ---------------- futures orders ---------------->  NIFTY order book
Bots (retail, institution, market maker)  ---- orders ---------------->  NIFTY order book
Har trade ka charge  ------------------------------------------------->  Exchange ka khaata
```

- Har khaata (player, bot group, Option Market Maker, Exchange) ek hi ledger mein. Naya paisa sirf tab banta hai jab Master kisi ko capital deta hai, aur wo alag line mein likha jata hai.
- Option kharidne par Option Market Maker bechta hai aur apna risk futures mein hedge karta hai. Isi hedge se option ke trades NIFTY ko hilate hain, jaise asli market mein. **[I]**
- Koi apni capital se zyada haare to position market mein band hoti hai. Phir bhi kami bache to Exchange ke khaate se bharti hai.
- Test: har step par saare khaaton ka jod = shuru ka jod. Ek paisa bhi idhar-udhar hua to test fail.
- Bots ka paisa khatam nahi hoga: noise bots 6 din mein 443,000 lot-point haare = ₹2.88 crore (lot 65). ₹50 crore se shuru karein to 100 din chalte hain. **[F]** hisaab, **[S]** ₹50 crore.

## 4. Roles

Sab numbers **[S]**, Master competition banate waqt badal sakta hai. Futures margin 12% maana hai: 24,000 par 1 lot = ₹1.87 lakh.

| Role | Capital | Kya kar sakta hai | Had | Kamayi kahan se |
|---|---|---|---|---|
| Retail | ₹5 lakh | Option kharidna, 2 lot tak futures | capital | direction |
| Big Player | ₹10 crore | Bada order tukdon mein (Accumulate / Distribute), option bechna | 5 minute ke volume ka 20%, position 500 lot | apni position |
| Hedge Fund | ₹25 crore | Iceberg, TWAP, hedge, option bechna | volume ka 15%, position 800 lot | apni position |
| Market Maker | ₹10 crore | Dono taraf ke bhaav: spread, size, inventory | inventory 300 lot; bhaav dena zaroori | spread, inventory ka risk uska |
| Volatility Manager | ₹2 crore | Bots ki halchal: Calm / Normal / Active | 15 minute mein ek kadam | apne trades |
| Event Manager | ₹2 crore | Event ka type aur waqt | din mein 3 | apne trades |
| Full Lab control | Master tay kare | Poora Market Lab | har badlaav sabko dikhega | apne trades |

Institution ka asar sirf uske order se aata hai. Role mil jaane se price nahi hilta.

## 5. Jahan plan aapas mein takrata hai, aur hal

| Baat | Dikkat | Hal [S] |
|---|---|---|
| Event / volatility chalane wala khud bhi trade kare | Use pehle se pata hoga (insider) | Badlaav sabko 2 minute pehle dikhe; event ki direction server us waqt chune |
| Full Lab control + ranking | Baaki players ke saath na-insafi | Unki ranking alag |
| ₹ ke hisaab se ranking | ₹10 crore wala hamesha aage | Role ke andar % return; der se aane wale ka hisaab uske join se |
| "Sirf control na kare, trade bhi kare" | Bina rule ke koi nahi maanega | 60 market-minute mein 1 trade nahi to control band |
| Crores ki capital, 300 lot ki book | Ek click mein price ud jayega | Volume ka % limit, aur 1% se bada jhatka ho to order ruk kar poochhe |
| Kabhi bhi shuru, raat ko bhi | 1 market din = 6 ghante 15 minute | Competition ki apni ghadi: 1x, 2x, 5x (1 ghanta 15 minute), 10x; Pause / Resume |
| 5 saal ka chart | Chal rahe competition ke purane candles badal jayenge | Sirf naye competition mein |
| Email | Galat email pakda nahi jayega (verification mail ke liye Google ki nayi permission chahiye) | Email sirf aapki sheet mein; baaki players ko kabhi nahi dikhega |

## 6. Bots

Aaj paanch bots hain: market maker, hedge fund, Big Player, retail aur background traders. Badlaav:
- Apni capital aur nafa-nuksaan ke hisaab se size badlenge.
- Player ke bade order par waise hi react karenge jaise kisi aur ke order par (peeche chalna, against jaana, spread badhana). Kisi ka naam dekh kar nahi.
- Player kam hon to bots ka volume zyada, player badhein to kam, taki market hamesha chalta rahe.
- Background traders random rahenge. **[I]** Inke bina book sookh jati hai; sirf 67% trades inse shuru hote hain, price ki disha baaki bots se aati hai.

## 7. Market kahan chalega (aapka faisla)

| | A. Google Darbaan (jo abhi hai) | B. Cloudflare |
|---|---|---|
| Order lagne ka waqt | 1.5–2.3 second (naapa hua) [F] | 1 second se kam [I] |
| Price | Har device baar-baar poochta hai | Khud aata hai, lagataar |
| 5x speed par 2 second | 10 second ka market | fark nahi padta [I] |
| Free had | Ek saath 30 request [F1] | 100,000 request/din aur 13,000 GB-s/din [F2]: ek competition din bhar (28 ghante tak) |
| Had paar hui to | Error, thodi der baad theek | Market agle din 05:30 IST tak band |
| Accounts, password, journal | Google sheet | Google sheet hi (Cloudflare par sirf market) |
| Aapka kaam | Deploy ki ijazat | Ek free account banana aur GitHub jodna |

Meri salah: **B**. Players ek doosre ke against khelenge to 2 second ki deri mein price badal chuka hoga.

Zerodha ka data ya login dono mein se kisi mein nahi jayega.

[F1] https://developers.google.com/apps-script/guides/services/quotas
[F2] https://developers.cloudflare.com/durable-objects/platform/pricing (128 MB par 13,000 GB-s = 101,562 second)

## 8. Kram

1. Chart aur drawing tools (chal raha hai, faisle ki zaroorat nahi)
2. Registration: ID 4 letters + 4 digits, password, email
3. Competition: banana, start / pause / resume / end, dashboard par chhota nishaan, request ya code, 5 saal ka chart, apni ghadi
4. Ledger + chalta market server par (roles se pehle, kyunki roles ki capital aur had isi mein rehti hai)
5. Roles aur permissions
6. Bots
