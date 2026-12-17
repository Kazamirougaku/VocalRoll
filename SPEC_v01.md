# SingingStudio v2.0 — 互動式視唱與練唱軟體開發規格書（Pure TypeScript 重構版）

> **文件用途**：本規格書為 SingingStudio v2.0 完整開發藍圖，全面由 Blazor WASM 重構為 **Vite + TypeScript + React** 純前端架構，並導入「古典五線譜（Bar 音符）」與「經典 MIDI 編輯器（Piano Roll）」雙視圖切換。設計採嚴格分層與低耦合模組化，方便維護與擴充。

---

## 一、技術棧與架構分層

### 1.1 技術選型
- **建置與語言**：`Vite` + `TypeScript`（`strict: true`），輸出純靜態前端檔案（無需後端伺服器，支援本機靜態伺服器或 Electron/PWA 封裝）。
- **UI 框架**：`React 18/19`（僅負責介面外框、Top/Bottom Bar、右側 8 張控制卡片、彈窗與狀態綁定）。
- **核心原則（效能與模組隔離）**：
  - **零框架污染**：所有樂理演算、檔案解析、時間軸換算、音訊引擎、Canvas 雙層渲染皆為**純 TypeScript 模組**，完全不依賴 React。
  - **高頻隔離**：60fps 掃描線、即時音準點與鋼琴鍵亮燈由 Canvas 渲染引擎直接讀取 `AudioEngine` 與 `StudioStore` 繪製，**絕不觸發 React 60fps 重繪**。React 端僅透過節流事件接收播放進度（~15Hz）與麥克風遙測（~25Hz）。
- **瀏覽器原生技術**：
  - Web Audio API + `AudioWorklet`（獨立音訊執行緒：MPM 音高偵測、RMS/CLIP 監測、無損 PCM 錄音）
  - `SignalsmithStretch.mjs`（MIT 授權 STFT 即時變調伴奏引擎）
  - 雙層高 DPI HTML5 `<canvas>`（底層靜態譜面 ＋ 上層 60fps 動態疊層）

### 1.2 模組化目錄結構
```text
singing-studio/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── public/
│   ├── vendor/SignalsmithStretch.mjs       # STFT 變調模組
│   └── worklets/micProcessor.worklet.js    # AudioWorklet 收音與 MPM 音高偵測
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── styles/
    │   ├── variables.css                   # 主題 CSS 變數定義
    │   ├── layout.css                      # 全螢幕雙欄佈局與軌道動畫
    │   └── controls.css                    # 右側 320px 控制面板與彈窗樣式
    ├── types/
    │   ├── song.ts                         # SongProject, Key/Tempo/TimeSig, Measure, Phrase, Note, JSON v1.1 DTO
    │   ├── render.ts                       # TrackRenderPayload, VisualNoteSlice, LyricBox, OverlayState
    │   ├── state.ts                        # StudioState, ViewMode, StaffLyricPlacement, LineLabelMode, LoopMode
    │   └── theme.ts                        # ThemeId, ThemePalette（6 套深色主題色票）
    ├── core/                               # 【純 TS 商業邏輯，零 DOM / 零 React 依賴】
    │   ├── theory/
    │   │   ├── lineOfFifths.ts             # 五度線座標、調性解析、移調（±24 半音）、全八度調號
    │   │   ├── accidentalEngine.ts         # 純 MIDI 初始拼寫、移調有效音高、小節臨時記號狀態機
    │   │   └── temperamentEngine.ts        # 十二平均律 / 5 限純律 / 1/4 音差中庸全音律
    │   ├── timeline/
    │   │   ├── timelineConverter.ts        # Tick <-> scoreMs <-> timelineMs <-> Bar.Beat 二分搜尋換算
    │   │   └── phraseSlicer.ts             # 全曲音域掃描、樂句切片、跨小節/跨句延音、弱起與 Ghost 標記
    │   └── parsers/
    │       ├── midiParser.ts               # 純 TS SMF Type 0/1 解析器（多軌摘要、不量化單音淨化）
    │       ├── lyricsDslParser.ts          # .txt 歌詞 DSL 解析與語法檢核
    │       └── projectBuilder.ts           # MIDI + 歌詞 1:1 對位合併、無歌詞 4 小節分句、JSON v1.1 匯出入
    ├── state/
    │   └── studioStore.ts                  # 單一真相來源 Store（發佈/訂閱 + useSyncExternalStore Hook）
    ├── audio/
    │   ├── audioEngine.ts                  # Web Audio 路由、SignalsmithStretch 同步、Lookahead 提示音與響板
    │   ├── wavCodec.ts                     # Mono 16-bit PCM WAV 編碼器與匯出
    │   └── recorder.ts                     # 時間軸對齊 Punch-in 覆寫錄音緩衝與唯讀 WAV 匯入管理
    ├── renderers/
    │   ├── IScoreRenderer.ts               # 譜面靜態渲染器策略介面與共用幾何工具
    │   ├── staffRenderer.ts                # 【模式 A】古典五線譜（Bar 音符 + C4 虛線 + 線音高標籤 + 音域外歌詞）
    │   ├── pianoRollRenderer.ts            # 【模式 B】經典 MIDI 編輯器（12 半音捲簾 + 黑白鍵盤 + 音域標示）
    │   ├── overlayRenderer.ts              # 【共用上層】60fps 掃描線、即時音準點與尾跡、鋼琴鍵動態亮燈
    │   └── trackCanvasController.ts        # 單一軌道（Track A 或 Track B）雙 Canvas 生命週期與 DPR 管理
    └── ui/
        ├── left/
        │   ├── KeyControlHeader.tsx        # Top Bar（原調、轉調、±8度、±半音、當前調性、視圖與譜面偏好切換）
        │   ├── DualTrackStage.tsx          # Track A / Track B 雙行交替舞台
        │   ├── PitchTrackRow.tsx           # 掛載 TrackCanvasController 之 React 容器
        │   └── SongStatusFooter.tsx        # Bottom Bar（曲名、小節:拍點、BPM、拍號）
        ├── right/
        │   ├── ControlPanel.tsx            # 右側 320px 面板（依序掛載 8 張卡片）
        │   ├── ThemeSelector.tsx           # 1. 佈景主題選單（6 主題）
        │   ├── FileDropZone.tsx            # 2. 多檔拖放/點擊載入、狀態列、匯出 JSON
        │   ├── PlaybackBar.tsx             # 3. 播/停/歸零、時間條、跳小節、上/選/下句、Loop 三態
        │   ├── AudioMixerPanel.tsx         # 4. 三軌獨立混音（伴奏 / 提示音 / 錄音回放）
        │   ├── TemperamentPanel.tsx        # 5. 音律三選一 ＋ 1:1 基準頻率
        │   ├── MaskTogglePanel.tsx         # 6. 記憶遮罩（隱藏拼音 / 隱藏歌詞 / 隱藏音高）
        │   ├── MicTunerPanel.tsx           # 7. 麥克風開關、RMS、CLIP 燈、±50c 指針與讀數
        │   └── RecordingPanel.tsx          # 8. 錄音/停止、計時、匯出 WAV、匯入 WAV、Offset(ms)
        └── modals/
            ├── MidiTrackSelectorModal.tsx  # 多軌 MIDI 主旋律挑選彈窗
            └── AlertModal.tsx              # 異常與對位診斷彈窗
```

---

## 二、介面佈局與互動規格

### 2.1 全螢幕雙欄佈局（Desktop 基準 `1672 × 942`）
- 頁面鎖定 `width: 100vw; height: 100vh; overflow: hidden; user-select: none;`。
- **左側主工作區（`flex: 1; min-width: 0; height: 100vh;`）**：
  - **Top Bar**：高度 `clamp(56px, 7.45vh, 70px)`。
  - **雙行軌道區（`DualTrackStage`）**：`flex: 1; min-height: 0; gap: 10px; padding: 6px 10px;`，`Track A` 與 `Track B` 垂直等高平分剩餘空間。
  - **Bottom Bar**：高度 `clamp(56px, 7.45vh, 70px)`。`[已變更，詳見 CHG-007：縮減至 clamp(37px, 5vh, 47px)]`
- **右側控制面板（`width: 320px; flex-shrink: 0; height: 100vh; overflow-y: auto; padding: 10px; gap: 10px;`）**。

### 2.2 Top Bar 控制項（由左至右）
1. **調性與移調控制群組**：
   - `原調：<Key>`（唯讀，無曲目時 `--`）
   - `轉調：<Key>`（固定寬度 `min-width: 120px`，未進入轉調段時淡化留白，進入 MIDI `0xFF 0x59` 轉調段時高亮顯示原譜轉調調性）
   - `[-8度]` / `[+8度]`（範圍 `[-2, +2]`；不為 `0` 時顯示 `8度: ±N`；僅影響譜面與提示音，不動伴奏）
   - `移調：±N` ＋ `[-半音]` / `[+半音]`（範圍 `[-24, +24]`；同步更新譜面調性、提示音與 `SignalsmithStretch` 伴奏音高）
   - `=> 當前真正調性：<Key>`
2. **譜面顯示切換群組（靠右對齊）** `[已變更，詳見 CHG-005、CHG-006、CHG-015、CHG-026：順序調整為 歌詞 → [英文 C4 | 簡譜 1](全範圍點擊切換) → [五線譜 | MIDI 編輯器](全範圍點擊切換)，且英文/簡譜同步套用至 MIDI 編輯器]`：
   - **視圖模式切換**：`[五線譜 | MIDI 編輯器]`（`viewMode: 'staff' | 'pianoRoll'`）
   - **僅於「五線譜模式」顯示之快捷選項**：
     - 線音高標記切換：`[英文 C4 | 簡譜 1]`（`lineLabelMode: 'english' | 'jianpu'`）
     - 歌詞位置下拉選單：`[歌詞：集中底部 | 集中頂部 | 智慧音域外(實驗)]`（`staffLyricPlacement: 'bottom' | 'top' | 'smart'`）

### 2.3 雙行交替舞台（`DualTrackStage`）
- **作用行（`.is-active`）**：`opacity: 1.0`，高亮外框 `--accent-color`，背景 `--bg-row-active`。
- **預讀待機行**：`opacity: 0.55`，邊框 `--border-color`，背景 `--bg-row-inactive`。
- **淡出過渡（`.is-fading-out`）**：`opacity: 0.0; transition: opacity 250ms ease-out;`（純淡出，切回待機時立即以 `0.55` 顯示無淡入）。
- **右上角狀態角標**：`[演唱中] {Id}. {StartBar}.{StartBeat} - {EndBar}.{EndBeat}` / `[預讀] ...` / `待機` / `空白預備`。
- **65% 預載狀態機**：
  - 進入新樂句立即取消任何進行中的淡出並切換 `activeRowId`。
  - 當前樂句進度達 `65%`（非 `SinglePhrase` Loop）時，若待機列尚未預載下一句，觸發 `isFadingOut = true`，`250ms` 後替換為下一句（若已是末句且 `LoopMode === 'allSong'` 則預載第 1 句，否則置空）並恢復 `opacity: 0.55`。

### 2.4 Bottom Bar 與右側 8 張控制卡片
- **Bottom Bar**：左側曲名；右側等寬字體（`tabular-nums`）顯示 `小節:拍點 {Bar}:{Beat:0.0}`（`scoreMs < 0` 時顯示 `前奏待機 (1:1)`）、`BPM: {bpm}`、`拍號: {num}/{den}`。
- **右側 8 張卡片**（完整保留既有功能）：
  1. **佈景主題**：下拉切換 6 套主題（`midnight` 深夜預設 / `spring` 春 / `summer` 夏 / `autumn` 秋 / `winter` 冬 / `rainbow` 彩虹）。`[已變更，詳見 CHG-028：於深夜與春櫻之間新增「白日」白色＋牛皮紙亮色主題，共 7 套]`
  2. **檔案載入**：多檔拖曳與點擊區（`.mid/.midi/.txt/.json/.mp3/.wav/.flac/.m4a/.ogg`）、三行狀態（樂譜 / 歌詞 / 伴奏）、標頭右側 `[匯出 JSON]` 鈕。
  3. **播放控制與跳轉**：`Loop` 三態鈕（關閉 / 單句 / 全曲）、播放/暫停、停止歸零、進度條與 `MM:SS.d`、跳至小節（支援 Enter）、`[◀] [樂句下拉選單] [▶]`。`[已變更，詳見 CHG-027：於下方新增 25%～200% 播放速度控制（滑桿＋快速按鈕）]`
  4. **三軌獨立混音**：伴奏音樂（預設 `0.85`）、提示音（預設 `0.65`）、錄音回放（預設 `0.85`），各自具備滑桿與靜音鈕；麥克風永不直出喇叭。`[已變更，詳見 CHG-003：新增提示音 8 種合成樂器音色選單，預設豎笛]`
  5. **音律切換**：`十二平均律` / `純律` / `中庸全音`，標頭右側即時顯示 `1:1 = {Hz} Hz`。
  6. **記憶遮罩**：`隱藏拼音`、`隱藏歌詞`、`隱藏音高`（三組獨立開關）。
  7. **麥克風與調音誤差**：開關麥克風、`-60 ~ 0 dBFS` RMS 條 ＋ `CLIP` 紅燈（`>= 0.988`，1.5s Peak Hold）、`±50 cents` 指針表（中央 `±20c` 綠色安全帶）、目標/實測/誤差讀數（`[rap]` 顯示 `RAP 模式`）。
  8. **錄音與回放校準**：錄音總長顯示、`[開始/停止錄音]`、`[匯出 WAV]`、`[匯入 WAV]`（唯讀回放檔）、`Offset(ms)` 整數微調。

---

## 三、雙模式譜面渲染規格（核心改版）

兩種模式皆由 `PhraseSlicer` 先掃描**全曲所有非 Rap 音符（套用當前 `semitoneShift` 與 `octaveShift`）**，產出統一的：
- `songMinStep` / `songMaxStep`（五線譜 7 音自然音階步數，`C4 = 0`）
- `songMinMidi` / `songMaxMidi`（MIDI 絕對半音編號，`C4 = 60`）
- 保證 Track A 與 Track B 垂直比例與音域完全一致對稱。

### 3.1 模式 A：古典五線譜 + Bar 音符（`staffRenderer.ts`）

#### A. 固定音符高度與五線譜幾何 `[已變更，詳見 CHG-009、CHG-012、CHG-013：兩線之間 1 個音符高 H、高度放大 5/4 且與譜線像素貼齊]`
- **核心幾何公式**：
  - 設單一音符長條高度為 **`H`**（所有音符高度完全固定一致）。
  - 每個自然音階步距（`1 StaffStep`，線 → 間 或 間 → 線）垂直間距嚴格等於 **`H`**。
  - 因此**兩條相鄰五線譜線之間的垂直距離嚴格等於 `2 * H`**。
  - 單一音符 Bar 垂直置中於對應的線或間中心 `centerY`，繪製範圍為 `[centerY - H / 2 + 0.5, centerY + H / 2 - 0.5]`（上下各留 `0.5px` 避免相鄰度數沾黏）。
- **動態縮放**：
  - 依可用譜面高度 `staffAreaH` 與可視總步數 `totalVisibleSteps` 計算：`H = clamp(staffAreaH / totalVisibleSteps, 6.0, 18.0)`（基準目標約 `10px ~ 14px`，超出螢幕時自動等比縮小確保不溢位）。

#### B. 五線繪製、C4 虛線與加線規則 `[已變更，詳見 CHG-001、CHG-002、CHG-010]`
- **譜表顯示範圍決定**（以 `C4 = 0` 為基準）：
  - 若全曲無非 Rap 音符：預設僅顯示高音譜表 `E4(2) .. F5(10)`。
  - **高音譜表（Treble）**：只要 `songMaxStep >= 1 (D4)` 即顯示 5 條實線：`E4(2), G4(4), B4(6), D5(8), F5(10)`。
  - **低音譜表（Bass）**：只要 `songMinStep <= -1 (B3)` 即顯示 5 條實線：`G2(-10), B2(-8), D3(-6), F3(-4), A3(-2)`。
  - 若全曲僅落在 `C4(0)` 單音，預設顯示高音譜表並帶出 `C4` 虛線。
- **`C4` 虛線（高／低音譜表錨點）**：
  - 凡同時顯示高音與低音譜表（大譜表），或音域觸及 `C4` 時，於 `StaffStep = 0 (C4)` 繪製**貫穿整行網格的水平虛線**（如 `setLineDash([6, 5])`）。
- **加線（Ledger Lines）**：
  - 對於超出已繪製五線範圍之音符（如高於 `F5` 的 `A5(12), C6(14)...` 或低於 `G2` 的 `E2(-12), C2(-14)...`），於該音符 Bar 水平區間 `[nx1 - 4, nx2 + 4]` 補繪對應偶數 `StaffStep` 之短加線。

#### C. 左側欄位：線音高標籤 ＋ 單直欄調號
- **左側總寬**：約 `58px`（`36px` 線音高標籤欄 ＋ `22px` 全八度單直欄調號區）。
- **線音高標籤欄（取代傳統譜號圖示）**：
  - 於每一條已繪製的五線譜線（`F5, D5, B4, G4, E4` 與 `A3, F3, D3, B2, G2`）以及 `C4` 虛線左側，精準對齊該線 `Y` 座標繪製音高文字。
  - **可切換兩種顯示格式（`lineLabelMode`）**：
    1. **`english`（英文科學音高記譜）**：直接標示 `F5`、`D5`、`B4`、`G4`、`E4`、`C4`、`A3`、`F3`、`D3`、`B2`、`G2`。
    2. **`jianpu`（簡譜數字 ＋ 高低音點，固定調對應線位）**：
       - 音名映射：`C=1, D=2, E=3, F=4, G=5, A=6, B=7`。
       - 八度高低音點（以中央 `C4..B4` 為無點基準）：
         - `Octave 4`（`C4..B4`）：無點（例 `C4→1`, `E4→3`, `G4→5`, `B4→7`）
         - `Octave 5`（`C5..B5`）：數字正上方繪製 1 顆圓點（例 `D5→2̇`, `F5→4̇`）
         - `Octave 6`：數字正上方繪製 2 顆垂直圓點
         - `Octave 3`（`C3..B3`）：數字正下方繪製 1 顆圓點（例 `A3→6̣`, `F3→4̣`, `D3→2̣`）
         - `Octave 2`（`C2..B2`）：數字正下方繪製 2 顆垂直圓點（例 `B2→7̣̣`, `G2→5̣̣`）
       - 註：上下點以 Canvas 繪製實心小圓點（半徑 ~1.3px），避免不同作業系統字型組合字元跑位。
- **單直欄調號區（`22px`）** `[已變更，詳見 CHG-020：僅於高音 E4..F5 與低音 G2..A3 五線範圍內顯示]`：
  - 於單一垂直欄中，對可視範圍內依當前調性需升降之音名軌道標示 `♯` 或 `♭`。
  - 曲中轉調（`0xFF 0x59`）於該小節起點插入寬 `min(mw * 0.35, 22) px` 之轉調區塊（雙細線 ＋ 單直欄新調號 / 還原號 `♮`）。

#### D. 音符、延音、弱起、Ghost 與 `[rap]` `[已變更，詳見 CHG-011、CHG-013、CHG-014：五線譜音符採內縮邊線方形開頭(中央標音高)＋2/3 透明度無邊線長條並與譜線貼齊]`
- **Bar 音符**：水平圓角長條，寬度對應時值；前置臨時記號（`♯ / ♭ / ♮ / ## / bb`）右對齊 `nx1 - 2` 並墊膠囊底色防重疊小節線。
- **跨小節／跨句延音**：切分為 `VisualNoteSlice`，於接續邊界繪製二次貝茲延音弧線；後半段不重複標臨時記號與歌詞。
- **句首弱起小節（`isPickup`）**：依弱起實際拍數分配寬度，該小節背景套用低對比暗色底區隔，音符維持高飽和。
- **句尾 Ghost 預覽音符（`isGhost`）**：採不透明降飽和色（`desaturateColor(color, 0.82, 0.72)`），不印臨時記號與歌詞，超出末小節線截斷。
- **`[rap]` 音符**：以虛線外框 `[3, 2]` 與中性灰底繪於視覺中線（有 `C4` 置於 `C4`，純高音置於 `B4`，純低音置於 `D3`）。
- **記憶遮罩「隱藏音高」**：隱藏所有音符 Bar、臨時記號、加線與左面板音準點；維持五線譜與統一歌詞區正常水平顯示。

#### E. 全曲音域掃描與統一歌詞帶（`staffLyricPlacement`）
所有歌詞（含 Ruby 拼音）在古典五線譜模式下皆**不再跟隨音符上下浮動**，統一水平對齊於專屬歌詞帶（固定高度 `lyricBandH ≈ 44px ~ 58px`，可容納主字＋上方 Ruby＋碰撞雙層錯開）：
1. **`'bottom'`（預設：全部集中最下方）**：
   - 於整個五線譜與最低音之下方保留獨立底部區域，所有歌詞統一置底水平排列。
2. **`'top'`（全部集中最上方）**：
   - 於小節號 / BPM 列之下、最高音與五線譜之上保留獨立頂部區域，所有歌詞統一置頂水平排列。
3. **`'smart'`（實驗性：智慧音域外配置）**：
   - 依全曲掃描之 `[songMinStep .. songMaxStep]` 自動決策：
     - **情況 1（未跨越 `C4`）**：若 `songMinStep >= 1`（全曲皆在高音譜 `D4` 以上）或 `songMaxStep <= -1`（全曲皆在低音譜 `B3` 以下）：
       - 將歌詞帶放置於 **`C4 (Step 0)` 所在區域**（於 `C4` 上下擴展出 `lyricBandH` 之水平走廊空間，若全曲在高音側則 `C4` 歌詞帶位於高音譜正下方；若全曲在低音側則 `C4` 歌詞帶位於低音譜正上方），歌詞膠囊背景微透明不遮蔽音符。
     - **情況 2（跨越 `C4`／高低音橫跨頻繁）**：
       - 無法放於 `C4` 中央走廊，自動移至音域最外側：比較「高音側超出 `F5` 的程度」與「低音側超出 `G2` 的程度」——若低音側較擁擠（或重心偏低，`songMinStep + songMaxStep < -2`）則統一置於**最上方**；否則統一置於**最下方**。
- **歌詞排版細節**：
  - 每個歌詞組（含複合 `[文字|拼音]`）左緣對齊 `max(gridLeftX + 2, noteStartX)`。
  - **主歌詞頂緣水平對齊**，有拼音者拼音固定浮於主字正上方展開，無拼音者主字仍維持同一水平線。
  - 若當前字框左緣 `< 前字框右緣 + 4px`，啟動奇偶雙層錯開防止重疊。`[已變更，詳見 CHG-018：改為單行水平微調防重疊，主歌詞統一齊平不換行]`

---

### 3.2 模式 B：經典 MIDI 編輯器（`pianoRollRenderer.ts`）

#### A. 12 平均律半音縱軸與音域裁切
- 每一橫列代表 `1` 個半音（MIDI Note Number），上下等高 `semiH`。
- 依全曲掃描結果裁切可視範圍：`minMidi = songMinMidi - 2`、`maxMidi = songMaxMidi + 2`（若總跨度 `< 16` 半音則上下對稱擴展至至少 `16` 半音，避免單列過厚）。`[已變更，詳見 CHG-022：寬音域導致單列過細時自動改依當前樂句音域裁切以維持可讀高度]`
- 底部保留專屬水平歌詞帶（`lyricBandH`），剩餘高度平分給 `maxMidi - minMidi + 1` 個半音列。

#### B. 左側直式鋼琴鍵盤與音域標示 `[已變更，詳見 CHG-006、CHG-017：統一採小黑框標示並優化簡譜高低音點間距]`
- **鍵盤寬度**：約 `54px`。
- **黑白鍵視覺**：
  - 依 `midi % 12` 區分白鍵（`0,2,4,5,7,9,11`）與黑鍵（`1,3,6,8,10`）。
  - 每個 `C` 音鍵（`midi % 12 === 0`）左側標示八度字樣（如 `C3`、`C4`、`C5`）。
- **歌曲音域標示（Vocal Range Indicator）**：
  - 於鍵盤最左側（寬 `4px`）繪製垂直音域指示條，標明全曲 `[songMinMidi .. songMaxMidi]` 之高低音邊界（使用主題 `accentColor`），並於最高與最低音鍵旁標示極值音名（如 `E3 ~ G5`）。
- **網格底紋**：
  - 白鍵列使用較淺軌道色（`spaceTrackBackground`），黑鍵列使用較深軌道色（`lineTrackBackground`）。
  - 每個 `C` 音列下方與主音列（依當前有效調性 `effectiveKey.tonic`）可繪製細微高亮底紋與加粗分隔線，方便辨識八度與主音。

#### C. 鋼琴鍵即時變色互動（繪於上層 60fps `overlayRenderer.ts`）
在 MIDI 編輯器模式下，左側鋼琴鍵盤支援**雙源即時亮燈**：
1. **樂譜播放目標鍵亮燈**：播放中當掃描線經過某顆非 Rap、非 Ghost 音符時，將其對應之有效 MIDI 鍵位以高亮主題色（`noteFill` / `accentColor`）填色，明確呈現目前該唱的按鍵。
2. **即時演唱音高鍵亮燈**：當麥克風開啟並偵測到有效人聲頻率 `detectedHz` 時：
   - 換算最接近之 MIDI 鍵位 `sungMidi = Math.round(69 + 12 * Math.log2(detectedHz / 440))`。
   - 若 `sungMidi` 落在可視範圍內，於該琴鍵覆蓋即時高亮色（依音準狀態：`±20c` 內用 `pitchAccurateColor` 綠、偏高用 `pitchHighColor` 紅、偏低用 `pitchLowColor` 藍；休止或暫停時以 `pitchAccurateColor` 顯示目前唱出的琴鍵）。
   - 若目標鍵與實唱鍵為同一鍵，顯示亮綠發光框；若不同鍵，兩鍵同時亮燈以便歌者直覺修正高低。

#### D. MIDI 編輯器音符與歌詞
- 音符為標準 Piano Roll 圓角長條（高度 `semiH - 2px`），跨小節延音可保留延音線或相連繪製；Bar 寬度足夠（`> 26px`）時於 Bar 內部左緣印出音名（如 `F#4`）。
- 歌詞與 Ruby 統一排列於底部歌詞帶，左緣對齊對應音符起點 X 座標，同樣具備雙層防碰撞錯開。
- 「隱藏音高」開啟時：隱藏所有 MIDI Bar、鍵盤目標鍵亮燈與音準軌跡，保留背景鍵盤、時間網格、掃描線與底部歌詞。

---

### 3.3 共用上層 60fps 動態疊層（`overlayRenderer.ts`）
- **垂直掃描線**：`lineWidth = 2.0`，顏色 `scanlineColor`；繪製前查詢底層快取的 `lyricBoxes`，凡與 `scanX ± 2px` 水平重疊之歌詞膠囊 Y 區間自動中斷留白，不遮字。
- **即時音準圓點與 300ms 尾跡**：
  - 啟用條件：`!maskHidePitch && isPlaying && hasActiveTargetNote && !isRap && !isGhost && hasValidPitch`。
  - 垂直位置：以當前目標音符中心 `targetCenterY` 為準，比例尺 **`0.15 px / cent`**，截斷上限 **`±150 cents`（`±22.5 px`）**（偏高 Y 減小向上）。
  - 顏色：`±20c` 內 `pitchAccurateColor`，`> +20c` `pitchHighColor`，`< -20c` `pitchLowColor`。
  - 尾跡保留 `300ms` 線性淡出；單幀 `|scanX - lastScanX| > 60px` 時立即清空舊尾跡；最新點半徑 `5.5px` 帶白色外框。

---

## 四、檔案格式與解析規則（完整保留）

### 4.1 載入與分流規則
- 單一檔案瀏覽器原生讀取（`.mid` 用 `ArrayBuffer`、`.txt/.json` 用 `text()`、伴奏音檔直接送 `audioCtx.decodeAudioData()`）。
- **互動順序**：
  - 載入 `.json`：取代全曲專案、清除暫存歌詞、移調／八度歸零並停播。
  - 先拖 `.txt` 再拖 `.mid`：`.txt` 先驗語法並暫存，待 MIDI 選定音軌後自動 1:1 合併。
  - 先拖 `.mid` 再拖 `.txt`：以 `.txt` 覆寫標頭、分句與歌詞並重新對位。
  - 純 `.mid`（無 `.txt`）：依 MIDI `0xFF 0x59` 設基準調性（預設 `C Major`），每 **4 小節自動分句**。
  - 拖入新伴奏音檔：重建 `SignalsmithStretch` 節點、停播歸零並清空主錄音緩衝；**保留既有樂譜與歌詞**。
  - 伴奏解碼失敗（如 Chrome 不支援 ALAC `.m4a`）時彈出 `AlertModal` 提示轉檔。

### 4.2 MIDI 解析（`midiParser.ts`）
- 支援 SMF Type 0 / Type 1（PPQ 模式），解析 `0x03`（Track Name）、`0x51`（Tempo，預設 120 BPM）、`0x58`（TimeSig，預設 4/4）、`0x59`（KeySig，支援多段曲中轉調）。
- 多條含音符之軌道時彈出 `MidiTrackSelectorModal` 供挑選主旋律軌（列出軌號、名稱、音符數與音域）。
- **單音淨化（嚴禁量化）**：依 `startTick` 升序、同 `startTick` 依 `midi` 降序保留最高音；若 `prev.endTick > curr.startTick` 則截斷前音至 `curr.startTick`（最短 `1 tick`）。

### 4.3 歌詞 DSL（`.txt`，`lyricsDslParser.ts`）
- 支援空行與 `#` / `//` 註解行。
- **標頭**：`@title:`、`@key:`（覆寫第 1 小節調性）、`@offset:`（整數 ms，支援正負）、`@scale:`（如 `3=1.5, 12=2.0`）。
- **樂句行**：`StartBar.StartBeat - EndBar.EndBeat | <歌詞 Token>`
  - 結束拍採含拍規則（`Math.floor(EndBeat) + 1.0`），起點寬容 `-2 ticks`。
  - Token 語法：`[rap]` / `[/rap]`（可跨句延續，支援緊貼文字）、`-`（延音轉音 `isMelisma = true`）、`[漢字|拼音]`（不可巢狀，括號內空白不拆詞）。
  - 1:1 對位檢核不符時盡力配對，並於 `AlertModal` 列出差異明細。

### 4.4 專案 JSON（v1.1，`projectBuilder.ts`）
- 一律匯出**未套用即時移調／八度之原始基準曲目**（包含所有 `1..TotalBars` 空小節與 `widthScale`、`tempoMap` 附 `startTick`、存在轉調時輸出 `keySignatureMap`）。

```json
{
  "version": "1.1",
  "meta": {
    "title": "Sample Song",
    "ppq": 480,
    "audioOffsetMs": 1250,
    "baseKey": { "tonic": "Eb", "mode": "major" }
  },
  "tempoMap": [{ "bar": 1, "beat": 1, "bpm": 120, "startTick": 0 }],
  "timeSignatureMap": [{ "bar": 1, "numerator": 4, "denominator": 4 }],
  "keySignatureMap": [
    { "bar": 1, "startTick": 0, "tonic": "Eb", "mode": "major" },
    { "bar": 3, "startTick": 3840, "tonic": "C", "mode": "major" }
  ],
  "phrases": [{ "id": 1, "start": { "bar": 1, "beat": 1 }, "end": { "bar": 4, "beat": 3 } }],
  "measures": [
    {
      "bar": 1,
      "widthScale": 1.0,
      "notes": [
        {
          "startTick": 0,
          "durationTick": 480,
          "pitch": { "step": "F", "alter": 0, "octave": 4 },
          "isRap": false,
          "isMelisma": false,
          "lyrics": [{ "text": "夜", "ruby": "よる" }]
        }
      ]
    }
  ]
}
```

---

## 五、核心時間軸、樂理與音律演算規格

### 5.1 統一時間軸（`timelineConverter.ts`）
- `scoreMs = timelineMs - audioOffsetMs`（`timelineMs >= 0` 為進度條原點）。
  - `audioOffsetMs > 0`（伴奏有前奏）：`scoreMs < 0` 掃描線停於 `gridLeftX`、底部顯示 `前奏待機 (1:1)`；跳第 1 小節/第 1 句跳至 `timelineMs = audioOffsetMs`。
  - `audioOffsetMs < 0`（伴奏缺前段）：`timelineMs < |audioOffsetMs|` 伴奏靜音，達 `|audioOffsetMs|` 從音檔 `0s` 起播。
- Tick 與毫秒雙向換算使用 `TempoSegment[]` 二分搜尋。

### 5.2 五度線移調與臨時記號狀態機
- 五度線座標：`F(-1), C(0), G(1), D(2), A(3), E(4), B(5)`；`alter = floorDiv(F + 1, 7)`。
- 移調：`semitoneShift % 12 === 0` 保留原調號（含 `Gb/Cb/C#`）；否則收斂至 `[-5 .. +6]`（`±6` 半音統一採 `#` 系）。
- 純 MIDI 拼寫：調內音取調內拼寫；調外白鍵優先取自然音 `♮` 避免 `##`/`bb`；調外黑鍵依調號正負決定 `#`/`b`（`K=0` 上行取 `#`、下行取 `b`）。
- 小節臨時記號狀態機：每小節重置為當前調號；Ghost、Rap 與跨小節延音後半段（`tiedFromPrev`）不繪製且**不更改**小節狀態表。

### 5.3 三種音律（`temperamentEngine.ts`）
- 基準主音 $m_{\text{tonic}}$ 為當前段落有效調性主音第 4 八度之 MIDI，$f_{\text{tonic}} = 440 \times 2^{(m_{\text{tonic}} - 69)/12}$。
- 有效 MIDI $m = \text{origMidi} + \text{semitoneShift} + \text{octaveShift} \times 12$，$\text{semi} = \text{mod}(m - m_{\text{tonic}}, 12)$，$\text{octDiff} = \text{floor}((m - m_{\text{tonic}})/12)$：
  1. **十二平均律**：$440 \times 2^{(m - 69)/12}$
  2. **5 限純律**：$f_{\text{tonic}} \times 2^{\text{octDiff}} \times [1, \frac{16}{15}, \frac{9}{8}, \frac{6}{5}, \frac{5}{4}, \frac{4}{3}, \frac{45}{32}, \frac{3}{2}, \frac{8}{5}, \frac{5}{3}, \frac{9}{5}, \frac{15}{8}][\text{semi}]$
  3. **1/4 音差中庸全音律**：以五度步數 `[0,-5,2,-3,4,-1,6,1,-4,3,-2,5][semi]` 計算 $(5^{0.25})^k$ 歸一化至 $[1, 2)$ 后乘上 $f_{\text{tonic}} \times 2^{\text{octDiff}}$。

---

## 六、音訊引擎、收音與錄音規格（完整保留）

### 6.1 路由與同步（`audioEngine.ts`）
- 三條獨立 `GainNode`：`musicGainNode`、`guideGainNode`、`playbackGainNode`。
- 統一發聲基準時刻：`tSync = audioCtx.currentTime + Math.max(0.05, stretchLatencySec)`。
- `SignalsmithStretch` 僅套用 `semitoneShift`（不套用 `octaveShift`）；`setUpdateInterval(0.02)` 供 `requestAnimationFrame` 內插 60fps 平滑時鐘。
- 暫停中調 `±半音` 不誤觸發播放；播放中調 `±半音` 即時依當前時間重新排程。

### 6.2 Lookahead 提示音與 `[rap]` 響板 `[已變更，詳見 CHG-003、CHG-004、CHG-008]`
- 每 `25ms` 預排未來 `100ms` 內事件：
  - 一般音符：`OscillatorNode('sine')` 設為當前音律 `freqHz`，包絡：`0.0001` →(15ms linear)`1.15` →(40ms exp)`1.0` → 結尾前 15ms linear 淡出至 `0.0001`。
  - `[rap]` 音符：`OscillatorNode('triangle')` 頻率 1ms 內 `1250Hz → 880Hz`，增益 35ms 內 `0.9 → 0.0001`。

### 6.3 麥克風 `AudioWorklet` 與 MPM 音高偵測
- `getUserMedia` 強制關閉前處理：`{ echoCancellation: false, noiseSuppression: false, autoGainControl: false }`；Worklet 輸出接 `gain=0` 靜音節點保活且零嘯叫。
- 每 `1024 samples` 計算 RMS dB 與峰值；`peak >= 0.988` 觸發 `CLIP` 並鎖定 `1.5s` Peak Hold。
- **MPM 演算法**：緩衝大小 `sampleRate <= 48000 ? 2048 : 4096`，門檻 `rmsDb > -50 dBFS`，偵測範圍 **`55 Hz ~ 1400 Hz`**；去直流偏移計算 NSDF，最高峰 `nMax >= 0.80`，取第一個 `>= 0.93 * nMax` 之波峰做拋物線內插。
- 休止／暫停／前奏自動切為標準 12-TET 半音階調音器；播放中對照目標音律頻率；`[rap]` 暫停音準誤差判定。

### 6.4 覆寫錄音、WAV 匯出入與 Offset
- 主錄音緩衝為以 `timelineMs = 0` 為原點之動態擴容 `Float32Array`，支援任意位置 Punch-in 覆寫（前方補靜音、覆寫重疊區、保留前後段）。
- 錄音時暫時靜音 `playbackGainNode`；暫停／停止／跳轉／切 Loop／關麥／非 Loop 播畢皆立即停止寫入。
- `[匯出 WAV]` 輸出標準 44-byte RIFF/WAVE **單聲道 16-bit PCM**（`{Title}_vocal.wav`）。
- `[匯入 WAV]` 存於獨立唯讀緩衝（不破壞主錄音緩衝），按下開始錄音時自動切回主錄音緩衝。
- `Offset(ms)` 正值提前音檔起播點抵消錄音延遲，負值延後起播。

---

## 七、6 套深色主題色票（完整保留）

| 欄位 / 主題 | `midnight` 深夜(預設) | `spring` 春 | `summer` 夏 | `autumn` 秋 | `winter` 冬 | `rainbow` 彩虹 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `outerBackground` | `#0B1320` | `#1A1622` | `#092328` | `#1C1410` | `#0D111A` | `#14151C` |
| `panelBackground` | `#0F1A2C` | `#211B2B` | `#0D2D33` | `#241A15` | `#121825` | `#1A1B24` |
| `cardBackground` | `#15233A` | `#2A2237` | `#123940` | `#2E211A` | `#182132` | `#222430` |
| `borderColor` | `#243656` | `#3D3250` | `#1F525C` | `#493429` | `#293752` | `#36394D` |
| `accentColor` | `#38BDF8` | `#F9A8D4` | `#38BDF8` | `#F59E0B` | `#BAE6FD` | `#A78BFA` |
| `textPrimary` | `#F1F5F9` | `#FDF2F8` | `#ECFEFF` | `#FEF3C7` | `#F8FAFC` | `#F8FAFC` |
| `textMuted` | `#94A3B8` | `#C4B5CE` | `#8EC5CE` | `#C9AD8C` | `#94A3B8` | `#A1A7BD` |
| `activeRowBackground` | `#0E1C31` | `#221C2D` | `#0D2E35` | `#251B15` | `#131B2B` | `#191B25` |
| `inactiveRowBackground` | `#091220` | `#15111C` | `#071B1F` | `#16100C` | `#090D14` | `#101118` |
| `spaceTrackBackground` | `#11223A` | `#241E2F` | `#0F343C` | `#291E17` | `#151D2E` | `#1C1E28` |
| `lineTrackBackground` | `#0A1628` | `#16121D` | `#071D22` | `#17100C` | `#0A0E16` | `#101118` |
| `tonicHighlightBackground` | `#7C2D12` | `#2D4F43` | `#1D5E4A` | `#7C2D12` | `#1E3A5F` | `#312E4A` |
| `staffLineColor` | `#6482A8` | `#7D6D99` | `#4E929E` | `#8C6753` | `#647EA8` | `#6E7499` |
| `barlineColor` | `#6082AF` | `#7B689B` | `#4E9AA8` | `#936A52` | `#6882B0` | `#71779C` |
| `beatLineColor` | `#1D3252` | `#322A42` | `#17464F` | `#3B2B21` | `#1F2B42` | `#292C3B` |
| `keySigColumnBackground` | `#0C1728` | `#1B1624` | `#0A252B` | `#1D1511` | `#0E131E` | `#151720` |
| `keySigSymbolColor` | `#CBD5E1` | `#F5D0FE` | `#CFFAFE` | `#FDE68A` | `#E2E8F0` | `#E2E8F0` |
| `noteFill` | `#38BDF8` | `#F9A8D4` | `#38BDF8` | `#F59E0B` | `#BAE6FD` | 7 音專屬色* |
| `noteBorder` | `#BAE6FD` | `#FCE7F3` | `#E0F2FE` | `#FEF3C7` | `#F8FAFC` | `#F8FAFC` |
| `rapNoteFill` | `rgba(148,163,184,0.25)` | `rgba(167,243,208,0.18)` | `rgba(153,246,228,0.18)` | `rgba(214,211,209,0.20)` | `rgba(203,213,225,0.20)` | `rgba(148,163,184,0.24)` |
| `rapNoteBorder` | `#94A3B8` | `#A7F3D0` | `#99F6E4` | `#D6D3D1` | `#CBD5E1` | `#CBD5E1` |
| `accidentalColor` | `#FDE047` | `#FDE68A` | `#FDE047` | `#FCA5A5` | `#FDE047` | `#FEF08A` |
| `tieColor` | `#7DD3FC` | `#FBCFE8` | `#7DD3FC` | `#FCD34D` | `#E0F2FE` | `#E2E8F0` |
| `lyricTextColor` | `#F1F5F9` | `#FDF2F8` | `#ECFEFF` | `#FEF3C7` | `#F8FAFC` | `#F8FAFC` |
| `rubyTextColor` | `#BAE6FD` | `#FBCFE8` | `#A5F3FC` | `#FDE68A` | `#BAE6FD` | `#DDD6FE` |
| `lyricPillBackground` | `rgba(11,19,32,0.80)` | `rgba(26,22,34,0.82)` | `rgba(9,35,40,0.82)` | `rgba(28,20,16,0.84)` | `rgba(13,17,26,0.84)` | `rgba(20,21,28,0.84)` |
| `scanlineColor` | `#FBBF24` | `#86EFAC` | `#FCD34D` | `#FBBF24` | `#38BDF8` | `#FBBF24` |
| `pitchAccurateColor` | `#22C55E` | `#4ADE80` | `#34D399` | `#4ADE80` | `#34D399` | `#4ADE80` |
| `pitchHighColor` | `#FB7185` | `#FB7185` | `#FB923C` | `#F87171` | `#FB7185` | `#FB7185` |
| `pitchLowColor` | `#60A5FA` | `#7DD3FC` | `#60A5FA` | `#38BDF8` | `#60A5FA` | `#60A5FA` |

- `*` 彩虹模式 7 音專屬色：`C=#FB7185, D=#FBBF24, E=#A3E635, F=#34D399, G=#38BDF8, A=#A78BFA, B=#F472B6`。

---

## 八、建議分階段實作里程碑（供 agy 執行）

1. **Phase 1 — 專案骨架與純 TS 核心層（`src/types/`, `src/core/`, `src/state/`）**：
   - 初始化 Vite + React + TypeScript 專案，完成 `LineOfFifths`、`AccidentalEngine`、`TemperamentEngine`、`TimelineConverter`、`MidiParser`、`LyricsDslParser`、`ProjectBuilder`、`PhraseSlicer` 與 `StudioStore`，並為核心演算撰寫單元測試。
2. **Phase 2 — 雙模式靜態渲染器（`src/renderers/`）**：
   - 實作 `IScoreRenderer`、`StaffRenderer`（五線、固定高度 `H` 與 `2H` 線距、C4 虛線、英文/簡譜線標記、三種歌詞帶模式）與 `PianoRollRenderer`（12 半音捲簾、鍵盤與音域標示）。
3. **Phase 3 — 音訊引擎、收音與 60fps 疊層（`src/audio/`, `public/worklets/`, `overlayRenderer.ts`）**：
   - 接入 `SignalsmithStretch.mjs`、`AudioWorklet` MPM、提示音／響板、覆寫錄音／WAV 匯出入，並連動 60fps 掃描線、音準尾跡與 Piano Roll 鋼琴鍵即時亮燈。
4. **Phase 4 — React UI 整合與驗證（`src/ui/`, `src/styles/`）**：
   - 實作雙欄全螢幕版面、Top/Bottom Bar、8 張控制卡、雙 Popout 彈窗、6 套主題切換與記憶遮罩，以範例 MIDI（含轉調與加速）與範例歌詞完成端對端驗證。