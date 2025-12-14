# P2P gRPC-Web Frontend 開発計画

## プロジェクト概要
WebRTC DataChannel 経由で gRPC-Web 通信を行う P2P フロントエンドアプリケーション

## 現状 (v0.0.1)
- [x] 基本的な React + Vite プロジェクト構成
- [x] 認証フロー (OAuth/Cookie ベース)
- [x] SignalingClient (WebSocket シグナリング)
- [x] WebRTCClient (P2P 接続管理)
- [x] DataChannelTransport (gRPC-Web over DataChannel)
- [x] 基本的な UI コンポーネント (Dashboard, AppList, ConnectionStatus, MessageLog)
- [x] Zustand 状態管理

## Phase 1: 機能強化 (優先度: 高)

### 1.1 Proto ファイル対応
- [x] Protocol Buffers コンパイラ統合 (Buf CLI)
- [x] 型安全な gRPC クライアント生成 (scraperClient.ts)
- [x] サービス定義からの自動コード生成 (npm run proto)

### 1.2 接続の信頼性向上
- [ ] 再接続ロジックの改善
- [ ] ICE 再起動のサポート
- [ ] 接続品質モニタリング

### 1.3 エラーハンドリング強化
- [ ] ユーザーフレンドリーなエラー表示
- [ ] リトライ機構
- [ ] オフライン対応

## Phase 2: UI/UX 改善 (優先度: 中)

### 2.1 ダッシュボード強化
- [ ] 接続履歴表示
- [ ] レイテンシ表示
- [ ] データ転送量表示

### 2.2 開発者ツール
- [ ] リクエスト/レスポンスインスペクター
- [ ] gRPC メソッド一覧表示
- [ ] ストリーミング対応

### 2.3 設定画面
- [ ] STUN/TURN サーバー設定
- [ ] タイムアウト設定
- [ ] ログレベル設定

## Phase 3: 本番運用準備 (優先度: 中)

### 3.1 セキュリティ
- [ ] CSP 設定
- [ ] 認証トークンの安全な管理
- [ ] XSS 対策

### 3.2 パフォーマンス
- [ ] コード分割
- [ ] バンドルサイズ最適化
- [ ] キャッシュ戦略

### 3.3 テスト
- [ ] ユニットテスト
- [ ] E2E テスト
- [ ] WebRTC モックテスト

## Phase 4: 拡張機能 (優先度: 低)

### 4.1 ストリーミング対応
- [ ] Server Streaming
- [ ] Client Streaming
- [ ] Bidirectional Streaming

### 4.2 マルチアプリ対応
- [ ] 複数アプリ同時接続
- [ ] アプリ切り替え UI
- [ ] 接続プール管理

## 技術スタック
- React 19
- TypeScript 5.9
- Vite 7
- Tailwind CSS 4
- Zustand 5
- Cloudflare Workers (デプロイ)

## 関連リソース
- 認証サーバー: cf-wbrtc-auth.m-tama-ramu.workers.dev
- シグナリング: wss://cf-wbrtc-auth.m-tama-ramu.workers.dev/ws
