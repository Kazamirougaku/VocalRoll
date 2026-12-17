# SingingStudio v2.0 規格變更紀錄（CHANGE_LIST）

本文件依據專案開發憲章，紀錄開發者於側邊實測後核准之規格調整項目。

---

## CHG-001：五線譜模式調性主音軌道底色強化標示
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.1、`src/renderers/staffRenderer.ts`、`src/renderers/pianoRollRenderer.ts`
- **變更內容**：
  - 五線譜模式比照 MIDI 編輯器模式，於當前小節有效調性主音（`tonicStepMod7`，含曲中轉調即時切換）之全八度軌道上，以高辨識度主題色（`tonicHighlightBackground`）填色標示，並在左側單直欄調號區同步延伸，協助歌者快速辨識調性基礎音。

## CHG-002：五線譜模式動態裁切可視音域範圍並維持音符等高
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.1.A、§3.1.B、`src/renderers/staffRenderer.ts`、`src/core/timeline/phraseSlicer.ts`
- **變更內容**：
  - 五線譜模式不再強制顯示完整高音（`E4..F5`）與低音（`G2..A3`）全譜表範圍，改比照 MIDI 編輯器依全曲實際音域 `[songMinStep .. songMaxStep]` 動態裁切可視自然音階步距（上下各留 2 步緩衝，最小可視跨度 11 步），以維持穩定且舒適的等高音符長條 `H` 與 `2H` 線距。
  - 僅繪製落於可視範圍內之古典五線譜線（含 `C4` 虛線）及其左側英文／簡譜線音高標籤；`[rap]` 音符改置於可視音域垂直中央。

## CHG-003：提示音（MIDI）合成器支援 8 種樂器音色（預設豎笛）
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §2.4、§6.2、`src/types/state.ts`、`src/audio/guideSynth.ts`、`src/audio/audioEngine.ts`、`src/state/studioStore.ts`、`src/ui/right/AudioMixerPanel.tsx`
- **變更內容**：
  - 提示音合成引擎由單一正弦波擴充為 8 種純 Web Audio 合成樂器音色（嚴格套用當前選擇之音律頻率 `freqHz`）：
    1. **豎笛 (`clarinet`，預設)**
    2. **長笛 (`flute`)**
    3. **中國笛 (`dizi`)**
    4. **鋼琴 (`piano`)**
    5. **Marimba (`marimba`)**：單音時值超過門檻（`> 0.55s`）自動轉為連續單音滾奏敲擊（Roll）
    6. **音樂盒 (`musicBox`)**
    7. **小提琴 (`violin`)**：拉弦音色與柔和抖音
    8. **Bass (`bass`)**：大提琴彈撥（Pizzicato）
  - 於右側第 4 張卡片「三軌獨立混音」中新增「提示音音色」下拉選單，支援播放中即時切換。

## CHG-004：提示音合成器新增正弦波（Sine）音色
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §6.2、`src/types/state.ts`、`src/audio/guideSynth.ts`
- **變更內容**：
  - 於「提示音音色」選單新增 **正弦波 (`sine`)** 選項（保留原純淨正弦波起音與衰減包絡，預設仍為豎笛 `clarinet`），共 9 種可切換提示音色。

## CHG-005：Top Bar 右側控制項順序調整
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §2.2、`src/ui/left/KeyControlHeader.tsx`
- **變更內容**：
  - 將 `[五線譜 | MIDI 編輯器]` 視圖切換鈕移至 Top Bar 最右側。
  - 靠右群組由左至右依序排列為：`歌詞位置下拉選單（五線譜模式顯示）` → `[英文 C4 | 簡譜 1]` → `[五線譜 | MIDI 編輯器]`。

## CHG-006：英文／簡譜標記設定同步套用至 MIDI 編輯器模式
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §2.2、§3.2、`src/ui/left/KeyControlHeader.tsx`、`src/renderers/IScoreRenderer.ts`、`src/renderers/pianoRollRenderer.ts`
- **變更內容**：
  - `[英文 C4 | 簡譜 1]` 切換鈕於五線譜與 MIDI 編輯器兩種模式下皆常駐顯示。
  - 於 MIDI 編輯器切換為「簡譜 1」模式時，左側鋼琴鍵盤之 `C` 八度標記、音域極值標示與音符 Bar 內部音名皆以固定調簡譜（含升降記號與 Canvas 繪製之高低音圓點）顯示。

## CHG-007：底部狀態列（Bottom Bar）高度縮減至原高度之 2/3
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §2.1、`src/styles/layout.css`
- **變更內容**：
  - 將左側主工作區最下方之 Bottom Bar 高度由 `clamp(56px, 7.45vh, 70px)` 縮減至原高度約 2/3（取整數）：`clamp(37px, 5vh, 47px)`，並同步微調內部膠囊上下內距以騰出更多雙行譜面垂直空間。

## CHG-008：移除提示音「中國笛」音色
- **日期**：2026-12-17
- **影響範圍**：`CHANGE_LIST.md` (`CHG-003`)、`src/types/state.ts`、`src/audio/guideSynth.ts`
- **變更內容**：
  - 自提示音合成器與下拉選單中移除「中國笛 (`dizi`)」音色，保留其餘 8 種提示音色（豎笛預設、正弦波、長笛、鋼琴、Marimba、音樂盒、小提琴、Bass）。

## CHG-009：五線譜兩線間距改為 1 個音符高（`stepSpacing = H / 2`）
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.1.A、`src/renderers/staffRenderer.ts`
- **變更內容**：
  - 調整古典五線譜垂直幾何比例：相鄰兩條五線譜線之間的距離改為等於單一音符高度 **`H`**（亦即相鄰自然音階步距 `1 StaffStep = H / 2`）。
  - 位於「間」上的音符（如 `D4`）完整填滿上下兩線（`C4` 與 `E4`）之間的空間；位於「線」上的音符（如 `E4`）置中於該線，上下各佔 `H / 2`。
  - 調性主音高亮底條同步以音符完整高度 `H`（`[centerY - H/2 .. centerY + H/2]`）呈現，精準對應主音音符之垂直軌道範圍。

## CHG-010：五線譜延伸填滿剩餘垂直空間，高／低音譜表外以虛線繪製
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.1.B、`src/renderers/staffRenderer.ts`、`src/core/timeline/phraseSlicer.ts`
- **變更內容**：
  - 五線譜比照 MIDI 編輯器，於維持音符高度 `H` 與 `stepSpacing = H / 2` 的前提下，上下自動延伸步距填滿整個可用譜面高度，不留大塊空白。
  - 高音譜表 5 條實線（`E4..F5`）與低音譜表 5 條實線（`G2..A3`）維持實線繪製；其餘譜表外之所有偶數線位（含 `C4` 及高於 `F5`、低於 `G2` 之延伸線）皆以貫穿整行之水平虛線繪製，並於左側補齊對應之英文／簡譜線音高標籤。

## CHG-011：五線譜音符改為「有邊線方形開頭＋2/3 透明度無邊線長條」
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.1.D、`src/renderers/staffRenderer.ts`
- **變更內容**：
  - 五線譜模式下，每顆音符起點改以高度等於 `barH`、理想寬度為 `barH` 的有邊線方形方塊（音符起音頭）繪製；若音符總寬度小於 `barH`（節奏密集時），方塊寬度自動壓縮至實際音符寬度 `min(barH, nw)` 防重疊。
  - 方塊後方剩餘長度以 `2/3` 透明度、無邊線之同色長條填滿；跨小節延音後半段（`tiedFromPrev`）不重複繪製開頭方塊，直接延續 2/3 透明度無邊線長條呈現延音感。

## CHG-012：五線譜音符與軌道高度放大至原 5/4（+25%）
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.1.A、`src/renderers/staffRenderer.ts`
- **變更內容**：
  - 將五線譜模式之音符高度 `H` 與軌道步距 `stepSpacing` 依 `5/4`（`1.25x`）放大（上限由 `stepSpacing = 10.5 / H = 21px` 調升至 `stepSpacing = 13 / H = 26px`），在確保曲目實際音域不溢出的前提下提供更清晰的視唱辨識度。

## CHG-013：五線譜音符方頭、延伸尾與譜線像素精準貼齊
- **日期**：2026-12-17
- **影響範圍**：`src/renderers/staffRenderer.ts`
- **變更內容**：
  - 將 `stepSpacing` 與基準中線對齊整數像素，並取消原先 `barH = H - 1` 的上下留縫；方形音頭邊框改為內縮 `lineWidth / 2` 繪製（Inset Stroke），使方形音頭外緣、2/3 透明延伸長條上下緣皆與五線譜線嚴格像素貼齊、零高低差。

## CHG-014：五線譜方形音符中央填入音高標記（支援英文／簡譜）
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.1.D、`src/renderers/staffRenderer.ts`
- **變更內容**：
  - 比照 MIDI 編輯器，於五線譜每顆非 Ghost、非延音後半段之方形音頭中央繪製對應音高文字（隨 Top Bar 切換為英文音名如 `C#4` 或固定調簡譜如 `♯1`、`1̇`），字級隨方塊寬度自動適配。

## CHG-015：Top Bar `[英文 C4 | 簡譜 1]` 改為全範圍點擊 Toggle 切換
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §2.2、`src/ui/left/KeyControlHeader.tsx`、`src/styles/controls.css`
- **變更內容**：
  - 將 `[英文 C4 | 簡譜 1]` 改為單一整塊可點擊切換之 Toggle 控制項，點擊元件內任意位置即直接於英文與簡譜之間切換，無需精準點擊未選中側。

## CHG-016：譜面上方小節號與拍速標記放大至與主歌詞同字級（14px）
- **日期**：2026-12-17
- **影響範圍**：`src/renderers/IScoreRenderer.ts`、`src/renderers/staffRenderer.ts`、`src/renderers/pianoRollRenderer.ts`、`src/renderers/overlayRenderer.ts`
- **變更內容**：
  - 將五線譜與 MIDI 編輯器頂部標頭列高度由 `22px` 微調至 `26px`，小節號與 `♩=BPM` 拍速文字放大為 `700 14px`（與主歌詞字級一致），並動態計算小節號寬度避免與拍速文字重疊。

## CHG-017：移除 MIDI 編輯器鍵盤重複標示並優化簡譜高低音圓點間距
- **日期**：2026-12-17
- **影響範圍**：`src/renderers/IScoreRenderer.ts`、`src/renderers/pianoRollRenderer.ts`、`src/renderers/staffRenderer.ts`
- **變更內容**：
  - 移除 MIDI 編輯器左側鋼琴鍵盤右側重複的純文字 `C` 音高標記，統一保留小黑框膠囊標示（涵蓋音域極值與不重疊之 `C` 八度參考鍵）。
  - 全面優化簡譜高低音圓點排版：導入視覺重心微移（高音點數字微下移、低音點數字微上移）、增大字體頂／底緣與圓點之間的清晰留白（≥ 2.2px）並加大實心圓點半徑（~1.45px），同時微調緊湊區字級與小黑框高度（18～20px），徹底解決高低音點與數字黏連不易辨識的問題。

## CHG-018：歌詞統一單行水平對齊，取消跨行錯開換列
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.1.E、`src/renderers/IScoreRenderer.ts`
- **變更內容**：
  - 取消歌詞碰撞時自動掉到第二行的雙層錯開機制；改為單行水平順推防重疊（相鄰膠囊間距不足時微幅右推、末字不超出右界），確保全句主歌詞始終嚴格齊平於同一水平基準線。

## CHG-019：五線譜臨時升降／還原記號改標示於音符正上方
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.1.D、`src/renderers/staffRenderer.ts`
- **變更內容**：
  - 將臨時記號（`♯ / ♭ / ♮ / 𝄪 / 𝄫`）由音符左側移至方形音頭正上方居中顯示（帶暗底膠囊），避免弱起小節起點或密集音符時擠壓覆蓋音頭內部音高文字。

## CHG-020：五線譜調號僅顯示於高音與低音五線譜範圍內
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.1.C、`src/core/timeline/phraseSlicer.ts`
- **變更內容**：
  - 左側調號欄與曲中轉調區塊之調號記號，僅繪製於標準高音譜表（`E4..F5`，`step 2..10`）與低音譜表（`G2..A3`，`step -10..-2`）範圍內，超出五線範圍（含虛線延伸區與中央 `B3..D4` 空隙）不再重複印出調號，比照真實五線譜慣例。

## CHG-021：修正同譜區跨小節延音弧線重複繪製成兩條交疊的問題
- **日期**：2026-12-17
- **影響範圍**：`src/renderers/staffRenderer.ts`
- **變更內容**：
  - 同一行（同譜區）內跨小節延音僅由前一小節之 `tiedToNext` 繪製單一連結弧線；`tiedFromPrev` 之接續弧線僅於該行第一小節（跨行／跨句延音情境）繪製，徹底消除同譜區兩條弧線交疊現象。

## CHG-022：恢復並保障 MIDI 編輯器寬音域曲目之音符可讀高度
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §3.2.A、`src/renderers/pianoRollRenderer.ts`
- **變更內容**：
  - 當全曲音域跨度過大（如超過 2～3 個八度，導致全曲視窗單列半音高度 `< 12px` 過細難讀）時，MIDI 編輯器自動改以當前樂句之實際音域（上下各留 2 半音、最少 16 半音）裁切可視鍵盤範圍，並還原音符高度與清晰字級比例，確保各種音域曲目下音符皆維持舒適可讀高度。

## CHG-023：新增標準 PWA 支援（桌面獨立視窗安裝與離線開啟）
- **日期**：2026-12-17
- **影響範圍**：`index.html`、`src/main.tsx`、`public/manifest.webmanifest`、`public/sw.js`、`public/icons/`
- **變更內容**：
  - 新增 `public/manifest.webmanifest`（採相對路徑 `start_url: "./"`、`display: "standalone"`，相容 GitHub Pages 子路徑與本機部署）與 `192×192` / `512×512` PNG 及 SVG 應用程式圖示。
  - 新增輕量離線快取 Service Worker（`public/sw.js`），預快取核心靜態資源、`SignalsmithStretch.mjs` 與 `micProcessor.worklet.js`，HTML 採 Network-First（線上自動更新）、靜態資源採快取更新策略，支援無網路離線啟動練唱。
  - 於 `src/main.tsx` 正式環境（`import.meta.env.PROD`）自動註冊 Service Worker，不干擾開發期 HMR。

## CHG-024：音符簡譜數字放大至歌詞同級（最高 14px），高低音圓點移至音符外側並採高對比亮色
- **日期**：2026-12-17
- **影響範圍**：`src/renderers/IScoreRenderer.ts`、`src/renderers/pianoRollRenderer.ts`、`src/renderers/staffRenderer.ts`
- **變更內容**：
  - 於 MIDI 編輯器與五線譜模式之音符內部僅繪製簡譜數字（與升降記號），不再壓縮高低音點於音符框內，使數字字級可放大至與主歌詞相同大小（最高 `14px`，並於窄框自動微調防溢位）。
  - 高音點（`octDiff > 0`）改繪於音符頂緣正上方、低音點（`octDiff < 0`）改繪於音符底緣正下方，圓點採用高對比主題亮色（`noteBorder`）搭配暗色細描邊，確保在深色底紋、主音底條與譜線上皆清晰可見不融底。

## CHG-025：五線譜臨時升降／還原記號自動避開音符上方簡譜高音點
- **日期**：2026-12-17
- **影響範圍**：`src/renderers/staffRenderer.ts`
- **變更內容**：
  - 五線譜模式處於簡譜顯示且該音符具有上方高音圓點時，臨時升降／還原記號膠囊自動依圓點層數向上位移至高音點正上方，確保記號與點點絕不重疊打架。

## CHG-026：Top Bar `[五線譜 | MIDI 編輯器]` 改為全範圍點擊 Toggle 切換
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §2.2、`src/ui/left/KeyControlHeader.tsx`
- **變更內容**：
  - 比照 `[英文 C4 | 簡譜 1]`（`CHG-015`），將最右側 `[五線譜 | MIDI 編輯器]` 亦改為單一整塊可點擊切換之 Toggle 控制項，點擊範圍內任意處即可直接切換視圖模式。

## CHG-027：新增播放速度控制（25%～200%，含滑桿與快速按鈕）
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §2.4、§6.1、`src/types/state.ts`、`src/audio/audioEngine.ts`、`src/state/studioStore.ts`、`src/ui/right/PlaybackBar.tsx`、`src/ui/left/SongStatusFooter.tsx`、`src/styles/controls.css`
- **變更內容**：
  - 於右側第 3 張卡片「播放控制與跳轉」最下方（小節／樂句切換下方）新增「播放速度」控制區，支援 `25%～200%`（`0.25x～2.0x`）調整，具備連續滑桿（5% 刻度）與 6 顆快速預設鈕（`25% / 50% / 75% / 100% / 150% / 200%`）。
  - 音訊引擎採變速不變調同步：`SignalsmithStretch` 伴奏、`Lookahead` 提示音／響板、錄音回放與 60fps 掃描線皆依 `playbackRate` 同步縮放時間軸並維持原音高；播放中調整速度即時無縫重排；錄音功能於非 100% 速度時提醒切回原速以確保人聲時間軸精度。

## CHG-028：新增「白日（白色＋淺棕牛皮紙）」佈景主題
- **日期**：2026-12-17
- **影響範圍**：`SPEC_v01.md` §2.4、§7、`src/types/theme.ts`、`src/App.tsx`、`src/styles/layout.css`、`src/styles/controls.css`、`src/renderers/staffRenderer.ts`、`src/renderers/pianoRollRenderer.ts`
- **變更內容**：
  - 於佈景主題選單的「深夜 (預設)」與「春櫻」之間新增第 7 套亮色主題 **「白日」（`daylight`）**，以象牙白與淺棕色牛皮紙為底色、深棕墨字與暖琥珀紅褐音符為主色系。
  - 補齊淺色模式專用對比色 CSS 變數（按鈕反白字色、狀態角標底色、轉調高亮字色、危險按鈕字色與音符內字色），確保亮／暗主題切換皆清晰易讀。

## CHG-029：網頁標題與 PWA 應用程式名稱更名為「VocalRoll 練唱工作站」
- **日期**：2026-12-17
- **影響範圍**：`index.html`、`public/manifest.webmanifest`、`src/audio/recorder.ts`、`src/state/studioStore.ts`
- **變更內容**：
  - 移除原標題中之「SingingStudio」與「v2.0」，統一更名為 **「VocalRoll 練唱工作站」**（PWA `short_name` 維持 `VocalRoll`）。











