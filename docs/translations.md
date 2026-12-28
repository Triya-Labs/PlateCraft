# Translations

The app's text is in `src/i18n/text.js`, one row for each piece of English, with Spanish, Hindi, Simplified Chinese and Japanese beside it. `src/i18n/index.js` explains the gaps such as `{n}`.

- `npm run check:text` lists English text from the shapes, reports, marking steps and warnings that has no row. It must be empty before a release.
- `npm run test:e2e` does the same for the text on the screens, and checks that every screen fits a small phone in each language.
- When you change an English sentence, change it in `text.js` too, or it goes back to English in the other languages.
- DXF files stay in English, because many machine controllers cannot read other scripts.
- Hindi, Chinese and Japanese use the fonts of the phone or computer, so nothing extra is downloaded and they work offline.

## For a native speaker to check

No native speaker has read these translations yet, and Settings says so. Once one has, set `checked: true` for that language in `src/i18n/index.js` and its name goes from the note. Someone who works in a fabrication shop should check these words first, because shops use more than one word for them.

| English | Spanish | Hindi | Chinese | Japanese |
| --- | --- | --- | --- | --- |
| Heel | talón | हील | 外弧 | 外側 |
| Throat | garganta | थ्रोट | 内弧 | 内側 |
| Cheek | lateral | चीक | 侧板 | 側板 |
| Gore | gajo | गोर | 节瓣 | ゴア |
| Miter bend | codo segmentado | माइटर बेंड | 虾米弯头 | エビ曲げ |
| Mitred joint | unión en inglete | माइटर जॉइंट | 斜接 | 留め継ぎ |
| Blank | desarrollo | ब्लैंक | 坯料 | ブランク |
| Flat pattern | desarrollo | फ्लैट पैटर्न | 展开图 | 展開図 |
| Mark out | trazar | मार्किंग | 划线 | けがき |
| Trammels | compás de varas | ट्रैमल | 地规 | 大コンパス |
| Crotch | entrepierna | क्रॉच | 叉口 | 股 |
| Shoe tap | zapata | शू | 斜角 | シュー |
| Knuckle radius | radio de rebordeo | नकल रेडियस | 过渡半径 | ナックルR |
| Turning vane | álabe | वेन | 导流片 | ベーン |
| Branch pipe | injerto | ब्रांच पाइप | 支管 | 枝管 |
| Grooved lock | engargolado plano | ग्रूव्ड लॉक | 平咬口 | 平はぜ |
| Pittsburgh lock | cierre Pittsburgh | पिट्सबर्ग लॉक | 联合角咬口（匹兹堡） | ピッツバーグはぜ |
