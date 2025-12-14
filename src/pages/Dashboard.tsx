import { useState } from 'react';
import { useP2PConnection } from '../hooks/useP2PConnection';
import { AppList } from '../components/AppList';
import { ConnectionStatus } from '../components/ConnectionStatus';
import { MessageLog } from '../components/MessageLog';

export function Dashboard() {
  const {
    apps,
    connections,
    connectToApp,
    disconnectFromApp,
    sendMessage,
    getTransport,
  } = useP2PConnection();

  const [selectedApp, setSelectedApp] = useState<string | null>(null);
  const [messageInput, setMessageInput] = useState('');
  const [grpcPath, setGrpcPath] = useState('/example.Service/Method');
  const [grpcRequest, setGrpcRequest] = useState('{"message": "hello"}');
  const [grpcResponse, setGrpcResponse] = useState<string | null>(null);
  const [grpcError, setGrpcError] = useState<string | null>(null);

  const handleConnect = async (appId: string) => {
    try {
      await connectToApp(appId);
      setSelectedApp(appId);
    } catch (error) {
      console.error('Failed to connect:', error);
    }
  };

  const handleSendMessage = () => {
    if (selectedApp && messageInput) {
      sendMessage(selectedApp, messageInput);
      setMessageInput('');
    }
  };

  const handleGrpcCall = async () => {
    if (!selectedApp) return;

    const transport = getTransport(selectedApp);
    if (!transport) {
      setGrpcError('Transport not available');
      return;
    }

    setGrpcError(null);
    setGrpcResponse(null);

    try {
      const request = JSON.parse(grpcRequest);
      const response = await transport.unary(
        grpcPath,
        request,
        (msg) => new TextEncoder().encode(JSON.stringify(msg)),
        (data) => JSON.parse(new TextDecoder().decode(data))
      );
      setGrpcResponse(JSON.stringify(response.message, null, 2));
    } catch (error) {
      setGrpcError(error instanceof Error ? error.message : 'Unknown error');
    }
  };

  const connectedApps = Array.from(connections.entries())
    .filter(([, conn]) => conn.status === 'connected')
    .map(([appId]) => appId);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column - Apps and Status */}
        <div className="lg:col-span-2 space-y-6">
          {/* Available Apps */}
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <h2 className="font-medium text-gray-900 mb-4">Available Apps</h2>
            <AppList
              apps={apps}
              connections={connections}
              onConnect={handleConnect}
              onDisconnect={disconnectFromApp}
            />
          </div>

          {/* gRPC Call Panel */}
          {connectedApps.length > 0 && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <h2 className="font-medium text-gray-900 mb-4">gRPC Call</h2>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-gray-600 mb-1">
                    Select App
                  </label>
                  <select
                    value={selectedApp || ''}
                    onChange={(e) => setSelectedApp(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  >
                    <option value="">Select an app...</option>
                    {connectedApps.map((appId) => (
                      <option key={appId} value={appId}>
                        {appId}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm text-gray-600 mb-1">
                    Method Path
                  </label>
                  <input
                    type="text"
                    value={grpcPath}
                    onChange={(e) => setGrpcPath(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-sm"
                    placeholder="/package.Service/Method"
                  />
                </div>

                <div>
                  <label className="block text-sm text-gray-600 mb-1">
                    Request (JSON)
                  </label>
                  <textarea
                    value={grpcRequest}
                    onChange={(e) => setGrpcRequest(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-sm h-24"
                    placeholder='{"key": "value"}'
                  />
                </div>

                <button
                  onClick={handleGrpcCall}
                  disabled={!selectedApp}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  Send Request
                </button>

                {grpcResponse && (
                  <div className="bg-green-50 p-3 rounded-lg">
                    <div className="text-sm text-green-800 font-medium mb-1">
                      Response:
                    </div>
                    <pre className="text-sm text-green-700 font-mono whitespace-pre-wrap">
                      {grpcResponse}
                    </pre>
                  </div>
                )}

                {grpcError && (
                  <div className="bg-red-50 p-3 rounded-lg">
                    <div className="text-sm text-red-800 font-medium mb-1">
                      Error:
                    </div>
                    <pre className="text-sm text-red-700">{grpcError}</pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Raw Message Panel */}
          {selectedApp && connections.get(selectedApp)?.status === 'connected' && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <h2 className="font-medium text-gray-900 mb-4">Send Raw Message</h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-lg"
                  placeholder="Enter message..."
                />
                <button
                  onClick={handleSendMessage}
                  className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                >
                  Send
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column - Status and Logs */}
        <div className="space-y-6">
          <ConnectionStatus />
          <MessageLog />
        </div>
      </div>
    </div>
  );
}
