# 團體遊戲（team-game）

多人一起玩的手機合作遊戲。第一款是「一起扛的迷宮」：每個人用自己的手機，只負責一個方向，一起把鋼珠推到終點。目前是單機原型。

## 線上網址

https://randy330-ren.github.io/team-game/

## 第一次設定

1. repo 必須是公開的（GitHub Pages 免費方案的限制）。
2. **Settings → Pages**：Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾 `/ (root)`，按 Save。
3. 等 1～2 分鐘，到上面的網址打開。

## 手機測試

- 陀螺儀只能在 **HTTPS** 網址運作，直接開本機檔案或 Claude 的預覽都不行（預覽會封鎖動作感測器）。
- 手機直拿、關掉螢幕旋轉，按「開始（啟用陀螺儀）」時會把當下角度當成水平。
- iPhone 會跳出動作權限詢問，要按「允許」。不小心按了「不允許」：設定 → Safari → 進階 → 網站資料，刪掉 `github.io` 的資料後重開。
- 電腦上可以用方向鍵或畫面上的搖桿玩。

## 開發

純 HTML + JavaScript，單一檔案 `index.html`，不需要建置。

```bash
npx serve .   # 本機預覽（陀螺儀仍需 HTTPS，手機測試請用線上網址）
```
