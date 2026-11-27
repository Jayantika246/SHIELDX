import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Compass,
  Cpu,
  FileBarChart2,
  GitBranch,
  LayoutDashboard,
  Menu,
  Radar,
  Settings,
  Shield,
  Sliders,
  X,
} from 'lucide-react';
import type { AnomalyEventResult, NavSection, SimulationSummary } from '../types/shieldx';

interface LayoutProps {
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
  activeSimulation: SimulationSummary | null;
  simulations: SimulationSummary[];
  onSelectSimulation: (simId: string) => void;
  wsConnected: boolean;
  recentAlerts: AnomalyEventResult[];
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'radar', label: 'Live Radar', icon: Radar },
  { id: 'trajectory', label: 'Trajectory Intelligence', icon: GitBranch },
  { id: 'motion', label: 'Motion Analysis', icon: Activity },
  { id: 'prediction', label: 'Prediction Lab', icon: Compass },
  { id: 'anomaly', label: 'Anomaly Detection', icon: AlertTriangle },
  { id: 'studio', label: 'Simulation Studio', icon: Sliders },
  { id: 'reports', label: 'Analytics & Reports', icon: FileBarChart2 },
  { id: 'models', label: 'Model Performance', icon: Cpu },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Layout: React.FC<LayoutProps> = ({
  activeNav,
  onSelectNav,
  activeSimulation,
  simulations,
  onSelectSimulation,
  wsConnected,
  recentAlerts,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [clockStr, setClockStr] = useState(() => new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC');

  useEffect(() => {
    const timer = setInterval(() => {
      setClockStr(new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC');
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const flaggedAlerts = recentAlerts.filter((a) => a.isAnomalous);

  const simStatusDisplay = !activeSimulation
    ? '○ Idle'
    : activeSimulation.status === 'running'
      ? '● Running'
      : activeSimulation.status === 'paused'
        ? '❚❚ Paused'
        : activeSimulation.status === 'completed'
          ? '✓ Completed'
          : '○ Idle';

  const simStatusTone = !activeSimulation
    ? 'text-slate-400'
    : activeSimulation.status === 'running'
      ? 'text-[#20D6B0]'
      : activeSimulation.status === 'paused'
        ? 'text-amber-400'
        : 'text-[#22D3EE]';

  const renderNavContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-4 py-4 border-b border-[#1A294B] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded bg-[#168BFF]/15 border border-[#168BFF]/40 flex items-center justify-center text-[#22D3EE]">
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <div className="font-display font-bold text-base tracking-tight text-white leading-none">
              SHIELD-X
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Trajectory Intelligence</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-slate-400 hover:text-white"
          aria-label="Close navigation menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scenario Switcher */}
      <div className="px-3 py-3 border-b border-[#1A294B]">
        <label htmlFor="active-sim-select" className="block text-[11px] text-slate-400 mb-1.5">
          Active Simulation Scenario
        </label>
        <select
          id="active-sim-select"
          value={activeSimulation?.id ?? ''}
          onChange={(e) => onSelectSimulation(e.target.value)}
          className="w-full bg-[#050B18] border border-[#1A294B] focus:border-[#168BFF] focus:outline-none rounded px-2.5 py-1.5 text-xs text-slate-200"
        >
          {simulations.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectNav(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded text-left text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#168BFF]/15 text-white border border-[#168BFF]/40 font-medium'
                  : 'text-slate-300 hover:text-white hover:bg-[#0F1D3D] border border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#22D3EE]' : 'text-slate-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3.5 border-t border-[#1A294B] text-[11px] text-slate-400 space-y-1">
        <div className="font-medium text-slate-300">Research Sandbox</div>
        <p className="leading-relaxed">
          Synthetic non-operational simulation environment for trajectory analytics & ML evaluation.
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#050B18] text-slate-100 flex">
      {/* Desktop Permanent Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 bg-[#0B1530] border-r border-[#1A294B] sticky top-0 h-screen">
        {renderNavContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/65" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-[264px] max-w-[85vw] bg-[#0B1530] border-r border-[#1A294B] h-full z-10">
            {renderNavContent()}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-[#081024]/95 backdrop-blur-sm border-b border-[#1A294B] px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 text-slate-300 hover:text-white border border-[#1A294B] rounded"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="font-display font-semibold text-sm text-white whitespace-nowrap shrink-0 lg:hidden">
              SHIELD-X
            </span>
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400 min-w-0">
              <span className="text-slate-200 font-medium whitespace-nowrap">
                {NAV_ITEMS.find((n) => n.id === activeNav)?.label}
              </span>
              {activeSimulation && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="truncate max-w-[260px] text-slate-400">{activeSimulation.name}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden md:flex items-center gap-3 text-xs font-mono">
              <span className={wsConnected ? 'text-[#20D6B0]' : 'text-amber-400'}>
                {wsConnected ? '● Stream Connected' : '○ Stream Reconnecting'}
              </span>
              <span className="text-slate-600" aria-hidden="true">|</span>
              <span className={simStatusTone}>{simStatusDisplay}</span>
              <span className="text-slate-600" aria-hidden="true">|</span>
              <span className="text-slate-300 tabular-nums">{clockStr}</span>
            </div>

            {/* Notifications Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                aria-label="Analytical alerts"
                className="relative p-2 text-slate-300 hover:text-white bg-[#0B1530] border border-[#1A294B] rounded transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {flaggedAlerts.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-[#050B18] text-[10px] font-mono font-bold flex items-center justify-center">
                    {Math.min(9, flaggedAlerts.length)}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-[#0B1530] border border-[#1A294B] rounded-lg shadow-xl z-40 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-[#1A294B] flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Recent Anomaly Alerts</span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onSelectNav('anomaly');
                      }}
                      className="text-[11px] text-[#22D3EE] hover:underline cursor-pointer"
                    >
                      Open Explorer
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-[#1A294B]">
                    {flaggedAlerts.length === 0 ? (
                      <div className="p-4 text-xs text-slate-400">No active anomaly alerts.</div>
                    ) : (
                      flaggedAlerts.slice(0, 6).map((ev, i) => (
                        <div key={i} className="p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between font-mono">
                            <span className={ev.severity === 'critical' ? 'text-rose-400' : 'text-amber-400'}>
                              {ev.severity === 'critical' ? '✖ Critical' : '▲ Warning'} · {ev.anomalyScore.toFixed(3)}
                            </span>
                            <span className="text-slate-500">T+{ev.timestampSec}s</span>
                          </div>
                          <p className="text-slate-300 leading-snug">{ev.summary}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Operator Profile */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 bg-[#0B1530] border border-[#1A294B] hover:border-slate-600 rounded transition-colors cursor-pointer"
              >
                {!avatarError ? (
                  <img
                    src="/src/assets/images/analyst_profile_avatar_1795691606696.jpg"
                    alt="Lead Trajectory Analyst"
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                    className="w-6 h-6 rounded object-cover"
                  />
                ) : (
                  <div className="w-6 h-6 rounded bg-[#168BFF]/25 text-[#22D3EE] flex items-center justify-center text-[11px] font-mono font-semibold">
                    JB
                  </div>
                )}
                <span className="hidden sm:inline text-xs text-slate-200 whitespace-nowrap">
                  Research Analyst
                </span>
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-60 bg-[#0B1530] border border-[#1A294B] rounded-lg shadow-xl p-3 z-40 text-xs space-y-2">
                  <div className="font-medium text-white">Jay Bhardwaj</div>
                  <div className="text-slate-400">Aerospace ML Research Session</div>
                  <div className="pt-2 border-t border-[#1A294B] flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onSelectNav('models');
                      }}
                      className="text-left text-slate-300 hover:text-[#22D3EE] flex items-center gap-2 py-1 cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      Model Benchmarks
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onSelectNav('settings');
                      }}
                      className="text-left text-slate-300 hover:text-[#22D3EE] flex items-center gap-2 py-1 cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      System Settings
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
