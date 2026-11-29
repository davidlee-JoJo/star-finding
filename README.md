# Star Finding

夜間深空攝影的規劃工具。選擇觀測地點與日期後，網站會算出日落至日出的時段，讓你拖動時間軸即時查看當下的星空，並把 Messier 與亮 NGC 天體依「高度優先、星等次之、月亮干擾扣分」排序，方便安排當晚要拍哪些目標。

線上版：<https://davidlee-JoJo.github.io/star-finding/>

## 功能

- **地點**：瀏覽器定位、OpenStreetMap 地圖點選、手動輸入座標。
- **星圖**：兩種視圖，可拖曳、滾輪或雙指縮放、點擊天體。
  - **3D 天頂**（預設）：站在地面往上看的第一人稱視角。拖曳方向與滑鼠移動相反（往左拖視角往左轉、往上拖視角往上抬）。地平線是一條橫線，每 15° 一個刻度、八方位名稱，30° 倍數另標方位度數；另有每 15° 一條的高度圈與方位線，30° 倍數加粗，天頂有標記。
  - **圓盤**：北在上、東在右、南在下、西在左的極投影全天圖。外圈有每 10° 一刻度的方位環與每 30° 的度數標籤，盤內有每 15° 的高度圈與方位線，四方位名稱標在盤內。
- **即時角度條**：星圖與時間軸之間固定顯示目前視線方位、仰角、視野，游標所在位置的仰角與方位，以及選取目標的座標。
- **時間軸**：日落前一小時至日出後一小時，依太陽高度繪出暮光色帶，可播放。
- **目標清單**：Messier 104 個（OpenNGC 未收錄 M24、M25、M40、M45、M73、M102）與 V 星等 11 以下的 NGC 702 個。點選任一列會把星圖對準該目標並高亮：3D 視圖轉向該方位，圓盤把目標移到正中央。手機版清單收在右側抽屜，預設收起，星圖佔滿整個畫面；點選目標後抽屜自動收起，直接看到星圖上的位置。
- **目標縮圖與別名**：全部 104 個 Messier 天體附實際拍攝縮圖（來自 Wikimedia Commons，僅採用公眾領域或 CC 授權），縮圖已下載到 `public/thumbs/`（約 3.7 MB），離線也能顯示。NGC 目標若無合適圖則留白。136 個目標附中文與英文別名，例如「仙女座星系 · Andromeda Galaxy」，搜尋時中英文皆可命中。
- **兩種評分模式**：
  - 加權：高度 45%、星等 35%、表面亮度 10%、目標大小 10%（權重可調）。月亮不列入計分。
  - 嚴格：先硬性排除（高度 < 30°、星等 > 11），再依高度與星等排序。
- **太陽系**：太陽、月球與七顆行星的星等、高度、方位、視直徑、相位。
- **主題**：深色、天文夜間（暗紅低亮度，保護暗適應）、跟隨系統。

## 評分公式

加權模式下，每個項目先換算成 0–100 分：

```
S_alt  = clamp((高度 − 10°) / 70°, 0, 1) × 100     高度 ≤ 10° 直接 0 分
S_mag  = clamp((13 − 星等) / 9, 0, 1) × 100
S_sb   = clamp((24 − 表面亮度) / 6, 0, 1) × 100     無表面亮度時取 60
S_size = clamp(目標大小 / 視野, 0, 1) × 100
總分   = Σ(權重 × 分數) / Σ權重
```

月亮不參與 DSO 評分。月亮的位置、相位與視直徑仍會顯示在太陽系分頁與星圖上。

## 本機開發

需要 Node 22 以上。Windows PowerShell 若封鎖 `npm.ps1`，請改用 `npm.cmd`。

```sh
npm.cmd install
npm.cmd run fetch-data     # 下載星表並產生 src/data 與 public/data
npm.cmd run dev            # http://localhost:5173
npm.cmd run typecheck
npm.cmd run build          # 輸出 dist/
npm.cmd run preview
```

`npm run fetch-data` 會把原始檔快取到 `scripts/.cache/`（不進版控），重跑時若快取存在就不重新下載。`scripts/validate-data.mjs` 可檢查座標範圍、Messier 缺漏與星座連線完整性。

## 部署

推送到 `main` 分支後，GitHub Actions（`.github/workflows/deploy.yml`）會執行型別檢查、建置並發佈到 GitHub Pages。首次部署需在儲存庫 Settings → Pages 將來源設為 GitHub Actions。

`vite.config.ts` 使用 `base: './'`，因此同時適用於 `/<repo>/` 子路徑與自訂網域。

定位功能需要安全來源（HTTPS 或 localhost），GitHub Pages 預設提供 HTTPS。

## 資料來源與授權

| 資料 | 來源 | 授權 |
| --- | --- | --- |
| 深空天體 | [OpenNGC](https://github.com/mattiaverga/OpenNGC) | CC BY-SA 4.0 |
| 恆星（mag ≤ 6） | [d3-celestial](https://github.com/ofrohn/d3-celestial) `stars.6.json` | BSD 3-Clause |
| 銀河 | [d3-celestial](https://github.com/ofrohn/d3-celestial) `mw.json` | BSD 3-Clause |
| 星座連線與邊界 | [Stellarium](https://github.com/Stellarium/stellarium) `modern_st` | CC BY-SA |
| 目標縮圖 | [Wikimedia Commons](https://commons.wikimedia.org/)（僅公眾領域與 CC 授權） | 各圖依其授權 |
| 地圖圖磚 | [OpenStreetMap](https://www.openstreetmap.org/copyright) | ODbL |
| 天文計算 | [astronomy-engine](https://github.com/cosinekitty/astronomy) | MIT |

縮圖檔名、授權與作者記錄在 `src/data/photos.json`，每筆都保留原始 Commons 頁面連結；圖片檔本身在 `public/thumbs/`。更新流程：

```sh
npm.cmd run fetch-photos    # 重新查詢 Commons 並更新 photos.json
npm.cmd run fetch-thumbs    # 下載縮圖到 public/thumbs
npm.cmd run fetch-data      # 合併到 public/data/dso.json
```

## 瀏覽器支援

以現代瀏覽器為目標（Chrome/Edge 123+、Firefox 120+、Safari 17.5+），使用 container queries、`dvh`、`color-scheme` 與 `light-dark()`。不支援的瀏覽器會退化為可讀的版面，定位與地圖仍可透過手動輸入座標使用。
