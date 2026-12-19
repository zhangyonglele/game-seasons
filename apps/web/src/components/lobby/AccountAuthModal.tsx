import { isValidLightAccountEmail } from '@seasons/protocol';
import {
  AlertTriangle,
  KeyRound,
  LogIn,
  Mail,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PendingAccountTakeover } from '../../adapters/WebSocketAdapter';

interface AccountAuthModalProps {
  open: boolean;
  currentAuthMode: 'guest' | 'account';
  currentAccountId: string | null;
  currentNickname: string;
  pendingTakeover: PendingAccountTakeover | null;
  lastError: string | null;
  onClose: () => void;
  onLogin: (accountId: string, forceTakeover?: boolean) => void;
  onRegister: (accountId: string, nickname: string) => void;
  onSwitchToGuest: () => void;
  onDismissTakeover: () => void;
  onClearError: () => void;
}

type AuthTab = 'login' | 'register';

export function AccountAuthModal({
  open,
  currentAuthMode,
  currentAccountId,
  currentNickname,
  pendingTakeover,
  lastError,
  onClose,
  onLogin,
  onRegister,
  onSwitchToGuest,
  onDismissTakeover,
  onClearError,
}: AccountAuthModalProps) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [loginId, setLoginId] = useState(currentAccountId ?? '');
  const [registerId, setRegisterId] = useState('');
  const [registerNickname, setRegisterNickname] = useState(currentNickname);
  const [localHint, setLocalHint] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLoginId((prev) => prev || currentAccountId || '');
      setRegisterNickname(currentNickname);
      setLocalHint(null);
    }
  }, [open, currentAccountId, currentNickname]);

  if (!open && !pendingTakeover) return null;

  const loginValid = isValidLightAccountEmail(loginId);
  const registerValid = isValidLightAccountEmail(registerId);

  const handleLoginSubmit = () => {
    const clean = loginId.trim();
    if (!isValidLightAccountEmail(clean)) {
      setLocalHint('请输入有效的邮箱格式（例如 mage@example.com）');
      return;
    }
    setLocalHint(null);
    onClearError();
    onLogin(clean, false);
  };

  const handleRegisterSubmit = () => {
    const cleanId = registerId.trim();
    if (!isValidLightAccountEmail(cleanId)) {
      setLocalHint('请输入有效的邮箱格式（例如 mage@example.com）');
      return;
    }
    setLocalHint(null);
    onClearError();
    const fallbackName = cleanId.split('@')[0]?.slice(0, 24) || '旅行法师';
    onRegister(cleanId, registerNickname.trim() || fallbackName);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-700/80 bg-slate-900 shadow-2xl overflow-hidden">
        {/* 顶部栏 */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-amber-400/20 to-sky-500/20 border border-amber-400/35 flex items-center justify-center text-amber-300">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-white">轻账号邮箱通行证 · 跨设备续玩</h2>
              <p className="text-[11px] text-slate-400">
                免密码凭邮箱直接回到原对局（仅校验格式），同时完整保留游客模式
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onDismissTakeover();
              onClose();
            }}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* 当前身份状态条 */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {currentAuthMode === 'account' ? (
                <UserCheck className="w-4 h-4 text-amber-300 shrink-0" />
              ) : (
                <Users className="w-4 h-4 text-sky-300 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="font-bold text-slate-200 truncate">
                  当前身份：
                  {currentAuthMode === 'account' && currentAccountId ? (
                    <span className="text-amber-300">轻账号 ({currentAccountId})</span>
                  ) : (
                    <span className="text-sky-300">游客模式</span>
                  )}
                </div>
                <div className="text-[10px] text-slate-400">
                  {currentAuthMode === 'account'
                    ? '账号 ID 仅自己可见，战绩永久计入大法师排行榜'
                    : '无状态本地断线重连（不占服务端账号库；注册轻账号即可上榜）'}
                </div>
              </div>
            </div>
          </div>

          {/* 防误顶号二次确认保护卡片 */}
          {pendingTakeover && (
            <div className="rounded-2xl border border-amber-400/50 bg-amber-950/40 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-xs font-extrabold text-amber-200">
                    防误顶号保护：该轻账号当前在线
                  </div>
                  <p className="text-xs text-amber-100/90 leading-relaxed">
                    {pendingTakeover.message}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onDismissTakeover}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => onLogin(pendingTakeover.accountId, true)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-extrabold bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer"
                >
                  确认接管并登录
                </button>
              </div>
            </div>
          )}

          {/* 错误提示 */}
          {(localHint || lastError) && !pendingTakeover && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/45 px-3 py-2 text-xs text-rose-200">
              {localHint ?? lastError}
            </div>
          )}

          {/* 登录 / 注册 Tabs */}
          <div className="grid grid-cols-2 rounded-xl bg-slate-950/80 border border-slate-800 p-1 gap-1">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setLocalHint(null);
                onClearError();
              }}
              className={`py-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                tab === 'login'
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              邮箱登录
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setLocalHint(null);
                onClearError();
              }}
              className={`py-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                tab === 'register'
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              注册轻账号
            </button>
          </div>

          {tab === 'login' ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  输入已注册的邮箱（免密码，仅校验邮箱格式）
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                  <input
                    type="email"
                    maxLength={120}
                    value={loginId}
                    onChange={(e) => {
                      setLoginId(e.target.value);
                      if (localHint) setLocalHint(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleLoginSubmit();
                    }}
                    placeholder="例如：mage@example.com"
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  换手机或重开浏览器输入此邮箱即可直接恢复原对局座位与排行榜积分；邮箱绝不对外公开。
                </p>
              </div>
              <button
                type="button"
                disabled={!loginValid}
                onClick={handleLoginSubmit}
                className="w-full py-2.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:brightness-110 text-slate-950 shadow-lg shadow-amber-500/20 cursor-pointer disabled:opacity-40"
              >
                登录并同步对局
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  邮箱轻账号（免验证，仅校验邮箱格式）
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                  <input
                    type="email"
                    maxLength={120}
                    value={registerId}
                    onChange={(e) => {
                      setRegisterId(e.target.value);
                      if (localHint) setLocalHint(null);
                    }}
                    placeholder="例如：alice@example.com（不对外展示）"
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  公开展示昵称
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={registerNickname}
                  onChange={(e) => setRegisterNickname(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleRegisterSubmit();
                  }}
                  placeholder="牌桌与排行榜上显示的法师名"
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>
              {currentAuthMode === 'guest' && (
                <div className="flex items-start gap-2 rounded-xl bg-emerald-950/35 border border-emerald-500/30 px-3 py-2 text-[11px] text-emerald-200">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    注册轻账号后可跨设备免密续玩并永久计入排行榜；若正在牌桌中，将无损保留当前座位。
                  </span>
                </div>
              )}
              <button
                type="button"
                disabled={!registerValid}
                onClick={handleRegisterSubmit}
                className="w-full py-2.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-sky-500 to-cyan-400 hover:brightness-110 text-slate-950 shadow-lg shadow-sky-500/20 cursor-pointer disabled:opacity-40"
              >
                注册并立即登录
              </button>
            </div>
          )}

          {/* 底部：保留/切回游客模式 */}
          <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-400">
              {currentAuthMode === 'account'
                ? '也可随时切回原游客身份与游客断线重连'
                : '无需注册，直接以游客身份畅玩也支持持久重连'}
            </span>
            {currentAuthMode === 'account' ? (
              <button
                type="button"
                onClick={() => {
                  onSwitchToGuest();
                  onClose();
                }}
                className="shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
              >
                切回游客模式
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
              >
                继续游客模式
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
