import { useP2PStore } from '../stores/p2pStore';

export function MessageLog() {
  const { messages, clearMessages } = useP2PStore();

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-medium text-gray-900">Message Log</h3>
        {messages.length > 0 && (
          <button
            onClick={clearMessages}
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            Clear
          </button>
        )}
      </div>

      <div className="h-64 overflow-y-auto bg-gray-50 rounded p-3 font-mono text-sm">
        {messages.length === 0 ? (
          <p className="text-gray-400 text-center py-4">No messages yet</p>
        ) : (
          <div className="space-y-2">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`p-2 rounded ${
                  msg.direction === 'sent'
                    ? 'bg-blue-50 text-blue-800'
                    : 'bg-green-50 text-green-800'
                }`}
              >
                <div className="flex items-center gap-2 text-xs opacity-70 mb-1">
                  <span>{msg.direction === 'sent' ? '→' : '←'}</span>
                  <span>{msg.appId}</span>
                  <span>{msg.timestamp.toLocaleTimeString()}</span>
                </div>
                <div className="break-all">{msg.data}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
