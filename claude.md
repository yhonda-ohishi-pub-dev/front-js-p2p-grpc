# P2P gRPC-Web Frontend

## プロジェクト概要
WebRTC DataChannel 経由で gRPC-Web 通信を行う P2P フロントエンド。
ブラウザからネイティブアプリに直接 gRPC 呼び出しを行う。

## アーキテクチャ
```
Browser ←──WebSocket(シグナリング)──→ Signaling Server
   ↑                                      ↓
   └────────WebRTC (P2P)────────────→ Native App
            └── DataChannel (gRPC-Web)
```

## 技術スタック
- React 19 + TypeScript 5.9
- Vite 7 (ビルド)
- Tailwind CSS 4
- Zustand 5 (状態管理)
- Cloudflare Workers (デプロイ)

## ディレクトリ構成
```
src/
├── api/                    # gRPC クライアント
│   ├── generated/          # 自動生成 (npm run proto)
│   ├── serializer.ts       # Protobuf シリアライザ
│   └── scraperClient.ts    # 型安全 gRPC クライアント
├── p2p/                    # P2P通信レイヤー
│   ├── SignalingClient.ts  # WebSocket シグナリング
│   ├── WebRTCClient.ts     # WebRTC 接続管理
│   ├── DataChannelTransport.ts  # gRPC over DataChannel
│   └── codec/              # エンコード/デコード
├── stores/                 # Zustand 状態管理
│   ├── authStore.ts        # 認証状態
│   └── p2pStore.ts         # P2P接続・アプリ一覧
├── hooks/                  # カスタムフック
│   ├── useP2PConnection.ts # P2P接続管理
│   └── useGrpcCall.ts      # gRPC呼び出し
├── components/             # UIコンポーネント
└── pages/                  # ページコンポーネント
```

## 主要フロー
1. OAuth認証 → Cookie取得
2. WebSocket接続 → シグナリングサーバー認証
3. アプリ一覧取得
4. WebRTC接続 (SDP/ICE交換)
5. DataChannel確立
6. gRPC-Web通信

## 外部サービス
- 認証/シグナリング: `cf-wbrtc-auth.m-tama-ramu.workers.dev`

## 参考リソース
- https://github.com/yhonda-ohishi/cf-wbrtc-auth - 認証/シグナリングサーバー (Cloudflare Workers)
- https://github.com/yhonda-ohishi-pub-dev/front-js-gcp - GCP版フロントエンド (参考実装)

## コマンド
```bash
npm run proto    # .proto から TypeScript 生成
npm run dev      # 開発サーバー
npm run build    # ビルド
npm run deploy   # Cloudflare Workers デプロイ
```

## Proto ソース
- リポジトリ: https://github.com/yhonda-ohishi-pub-dev/scrape-vm
- ファイル: `proto/scraper.proto`
- 設定: `buf.gen.yaml`

---

計画は /plan.md に記載

# 重要事項
コンテキスト内での作業を保証するため、
コンテキストが50%を超えたら、下記の内容を含む引継書を作成

# 引継書
- plan フォルダがなければ作成
- ファイル名: 引継ぎyymmdd-hhmm.md 形式
- 含める内容
  - 現在実施中のplan.mdの内容
  - 確認すべき参考資料(fullpath/ url)

# 引継ぎ実施手順
`/continue` コマンドで実行
