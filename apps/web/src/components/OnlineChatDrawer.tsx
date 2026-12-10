import type { RoomChatEntry } from '@seasons/protocol';
import { MessageSquare, Send, X } from 'lucide-react';
import { useState } from 'react';

interface Props {
  open: boolean;
  onClose: () => void;
  messages: RoomChatEntry[];
  onSend: (text: string) => void;
  roomCode?: string;
}

export function OnlineChatDrawer({ open, onClose, messages, onSend, roomCode }: Props) {
  const [text, setText] = useState('');

  if (!open) return null;

  const submit = () => {
    if (!text.trim()) return;
    onSend(text);
    setText('');
  };

  return (
    <div className="fixed right-3 bottom-3 top-14 w-80 z-40 rounded-2xl border border-slate-700/90 bg-slate-950/95 backdrop-blur-xl shadow-2xl flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <MessageSquare className="w-4 h-4 text-sky-400" />
          房间聊天 {roomCode ? `· ${roomCode}` : ''}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {messages.length === 0 ? (
          <div className="text-xs text-slate-500 text-center py-8">暂无聊天消息</div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-2 text-xs"
            >
              <div className="font-bold text-sky-300 text-[11px]">{m.senderName}</div>
              <div className="text-slate-200 mt-0.5 break-words">{m.text}</div>
            </div>
          ))
        )}
      </div>

      <div className="p-2.5 border-t border-slate-800 flex items-center gap-2">
        <input
          type="text"
          maxLength={300}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder="输入消息…"
          className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-sky-400"
        />
        <button
          type="button"
          onClick={submit}
          className="p-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
