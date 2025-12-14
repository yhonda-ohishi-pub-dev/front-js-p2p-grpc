# P2P gRPC-Web Frontend

WebRTC DataChannel 経由で gRPC-Web 通信を行う P2P フロントエンドアプリケーション。

## アーキテクチャ

```
Browser                          App (Native/Desktop)
   |                                    |
   |  1. WebSocket (シグナリング)        |
   |<---------------------------------->|
   |                                    |
   |  2. WebRTC (P2P接続)               |
   |<=================================>|
   |                                    |
   |  3. DataChannel (gRPC-Web)         |
   |<--------------------------------->|
```

## 主要コンポーネント

### P2P レイヤー (`src/p2p/`)

| ファイル | 説明 |
|---------|------|
| `SignalingClient.ts` | WebSocket によるシグナリング (SDP/ICE 交換) |
| `WebRTCClient.ts` | WebRTC 接続管理、DataChannel 作成 |
| `DataChannelTransport.ts` | gRPC-Web over DataChannel |
| `codec/envelope.ts` | gRPC エンベロープのエンコード/デコード |
| `codec/frame.ts` | フレーム処理 |

### 状態管理 (`src/stores/`)

- `authStore.ts` - 認証状態
- `p2pStore.ts` - P2P 接続状態、アプリ一覧、メッセージログ

### フック (`src/hooks/`)

- `useP2PConnection.ts` - P2P 接続の初期化と管理
- `useGrpcCall.ts` - gRPC 呼び出しヘルパー

## セットアップ

```bash
# 依存関係インストール
npm install

# 開発サーバー起動
npm run dev

# ビルド
npm run build

# Cloudflare Workers にデプロイ
npm run deploy
```

## 環境変数

`.env.example` を `.env` にコピーして設定:

```env
VITE_AUTH_URL=https://cf-wbrtc-auth.m-tama-ramu.workers.dev
VITE_SIGNALING_URL=wss://cf-wbrtc-auth.m-tama-ramu.workers.dev/ws
```

## 使い方

### 1. ログイン
OAuth 認証でログイン

### 2. アプリ一覧
オンラインのアプリが表示される

### 3. 接続
アプリを選択して「Connect」をクリック

### 4. gRPC 呼び出し
- Method Path: `/package.Service/Method` 形式
- Request: JSON 形式でリクエストボディを入力
- 「Send Request」で実行

## 技術スタック

- **React 19** - UI フレームワーク
- **TypeScript 5.9** - 型安全性
- **Vite 7** - ビルドツール
- **Tailwind CSS 4** - スタイリング
- **Zustand 5** - 状態管理
- **React Router 7** - ルーティング
- **Cloudflare Workers** - デプロイ先

## ディレクトリ構成

```
src/
├── App.tsx              # ルーティング、認証プロバイダー
├── main.tsx             # エントリーポイント
├── components/
│   ├── layout/          # レイアウトコンポーネント
│   │   ├── MainLayout.tsx
│   │   ├── Header.tsx
│   │   └── Sidebar.tsx
│   ├── AppList.tsx      # アプリ一覧
│   ├── ConnectionStatus.tsx  # 接続状態表示
│   └── MessageLog.tsx   # メッセージログ
├── pages/
│   ├── Login.tsx        # ログインページ
│   ├── AuthCallback.tsx # OAuth コールバック
│   └── Dashboard.tsx    # メインダッシュボード
├── stores/
│   ├── authStore.ts     # 認証状態
│   └── p2pStore.ts      # P2P 状態
├── hooks/
│   ├── useP2PConnection.ts  # P2P 接続フック
│   └── useGrpcCall.ts   # gRPC 呼び出しフック
└── p2p/
    ├── index.ts         # エクスポート
    ├── SignalingClient.ts
    ├── WebRTCClient.ts
    ├── DataChannelTransport.ts
    └── codec/
        ├── envelope.ts
        └── frame.ts
```

## 開発計画

詳細は [plan.md](./plan.md) を参照。

## ライセンス

Private
