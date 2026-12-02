# Parkit (React Native CLI, JavaScript)

Parkit ke 40 screens ka React Native port: wahi Signalblau UI (colors, fonts, sizes), poora flow, Köln-Ehrenfeld ka real map, English + Deutsch.

## Chalane ke steps

```bash
npm install
npm run assets          # fonts ko iOS/Android me link karta hai (ek baar; already linked, safe to re-run)
cd ios && bundle install && bundle exec pod install && cd ..   # sirf iOS ke liye (Mac)
npm start               # Metro
npm run android         # ya: npm run ios
```

Zaroori: React Native 0.88 ke hisaab se Node 20+, Android Studio (JDK 17) ya Xcode.

## Responsive scaling

Design 393 x 852 phone par bana tha. `src/theme/responsive.js` me 4 helpers hain, sab design pixel lete hain:

| Helper | Library | Kahan use hota hai |
| --- | --- | --- |
| `s(px)` | `scale` (react-native-size-matters) | width, padding, radius, icon size |
| `vs(px)` | `verticalScale` | heights, vertical gaps, hero areas |
| `ms(px)` | `moderateScale` | chhote gaps, button heights, radius |
| `rf(px)` | `RFValue` (react-native-responsive-fontsize) | saare font sizes (clamped 0.86x se 1.16x) |
| `bw(px)` | `moderateScale` (factor 0.25) | borders: crisp rehte hain |

393 x 852 par har value exactly design jaisi aati hai; chhote/bade phones par proportion me badalti hai.
`SafeAreaView` (react-native-safe-area-context) har screen me `src/ui/components.js` ke `Screen` me hai: top inset SafeAreaView se, bottom inset foot/scroll padding se.

## Colors aur fonts

- Colors: `src/theme/colors.js` (blue #0A4C9B, green #1E7B48, amber #F5B800, red #C1121F, ink #12161C ...).
- Fonts: `assets/fonts` (Barlow Bold, Barlow Condensed Bold, Inter 400/500/600/700). Web design me Apple ka DIN pehle tha; yahan Barlow dono platforms par same dikhta hai. Names `src/theme/typography.js` me.

## Structure

```
App.js                    SafeAreaProvider + demo world ka tick
src/phone/Root.js         screen host: transitions, bottom sheet, toast, Android back button
src/screens/              40 screens (firstrun, setup, finding, waiting, parking, you)
src/ui/                   components, icons, mascot, car art, lock screen
src/map/KerbMap.js        react-native-svg map (pan, pinch, zoom, route, badges)
src/world/                simulation (store, geo, data) + ehrenfeld.json (OpenStreetMap)
src/flow.js               screen ids, lanes, names
scripts/build-ground.mjs  map ko demo area tak clip karta hai (npm run ground)
```

Navigation `react-navigation` nahi, original ki tarah store ka apna stack hai (`acts.go / back / reset / backTo`). Android hardware back button hooked hai.

## Demo

Home ke neeche "Prototype · sample data" ya Settings > Demo tools: scenarios (space frees, taken, offline ...), demo clock, aur 40 me se kisi bhi screen par jump.

## Tests

`npm test`: saari 40 screens render hoti hain (EN + DE) aur ek flow test (search, route, arrival).

## Dhyan rakhne wali baatein

- Data sab sample hai (backend/real GPS nahi). Location ek fixed Ehrenfeld point hai.
- Map OpenStreetMap ka clipped snapshot hai (offline). Attribution map par dikhti hai.
- Settings/state app band hone par save nahi hota (original me bhi localStorage tha; AsyncStorage jod sakte ho).
# blue-new-parkit
