import { useP2PStore } from '../stores/p2pStore';

export function ConnectionStatus() {
  const { wsConnected, wsError, connections } = useP2PStore();

  const connectedApps = Array.from(connections.entries()).filter(
    ([, conn]) => conn.status === 'connected'
  );

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4">
      <h3 className="font-medium text-gray-900 mb-3">Connection Status</h3>

      <div className="space-y-3">
        {/* WebSocket Status */}
        <div className="flex items-center justify-between">
          <span className="text-sm text-gray-600">WebSocket</span>
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                wsConnected ? 'bg-green-500' : 'bg-red-500'
              }`}
            />
            <span className="text-sm font-medium">
              {wsConnected ? 'Connected' : 'Disconnected'}
            </span>
          </div>
        </div>

        {wsError && (
          <div className="text-sm text-red-600 bg-red-50 p-2 rounded">
            {wsError}
          </div>
        )}

        {/* Connected Apps */}
        <div className="border-t border-gray-100 pt-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-gray-600">Connected Apps</span>
            <span className="text-sm font-medium">{connectedApps.length}</span>
          </div>

          {connectedApps.length > 0 && (
            <ul className="space-y-1">
              {connectedApps.map(([appId]) => (
                <li
                  key={appId}
                  className="text-sm text-gray-700 bg-green-50 px-2 py-1 rounded"
                >
                  {appId}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
