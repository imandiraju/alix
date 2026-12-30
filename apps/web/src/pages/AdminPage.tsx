import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { REALTIME_URL, loadBalancedFetch } from '../services/socket';
import { useAuth } from '../context/AuthContext';
import {
  ShieldCheck,
  Key,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Eye,
  EyeOff,
  Save,
  Server,
  Zap,
  Lock,
  Layers,
  Users,
  Activity,
  Award,
  GitBranch,
  RotateCcw,
  Workflow,
  Download,
  Copy,
  Send,
  Wrench,
} from 'lucide-react';

export const AdminPage: React.FC = () => {
  const { user } = useAuth();

  // Configuration state from backend
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<any>(null);
  const [metrics, setMetrics] = useState<any>(null);

  // Form edit state
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiKeysPoolInput, setApiKeysPoolInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [primaryModel, setPrimaryModel] = useState('google/gemini-2.5-flash-lite');
  const [fallbackModel, setFallbackModel] = useState('openai/gpt-4o-mini');

  // Load Balancer state
  const [lbTelemetry, setLbTelemetry] = useState<any>(null);
  const [lbStrategy, setLbStrategy] = useState<string>('weighted_latency');
  const [maxConcurrentAi, setMaxConcurrentAi] = useState<number>(8);
  const [isUpdatingLb, setIsUpdatingLb] = useState(false);

  // Self-Healer & n8n Automation state
  const [autoHealer, setAutoHealer] = useState<any>(null);
  const [isHealing, setIsHealing] = useState(false);
  const [n8nEnabled, setN8nEnabled] = useState(false);
  const [n8nWebhookUrl, setN8nWebhookUrl] = useState('');
  const [n8nSecret, setN8nSecret] = useState('');
  const [n8nEvents, setN8nEvents] = useState<string[]>([]);
  const [n8nAvailableEvents, setN8nAvailableEvents] = useState<string[]>([]);
  const [n8nLogs, setN8nLogs] = useState<any[]>([]);
  const [isSavingN8n, setIsSavingN8n] = useState(false);
  const [isTestingN8n, setIsTestingN8n] = useState(false);

  // Status & action messages
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [testResult, setTestResult] = useState<any>(null);

  // Educator AI Licenses state
  const [teachers, setTeachers] = useState<any[]>([]);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [togglingTeacherId, setTogglingTeacherId] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin';

  // Load config & metrics (Admin Only)
  const fetchAdminData = async () => {
    if (!isAdmin) return;
    try {
      setLoading(true);
      const token = localStorage.getItem('alix_auth_token') || '';
      const [configRes, metricsRes, teachersRes, lbRes, healRes, n8nRes] = await Promise.all([
        loadBalancedFetch('/api/admin/config', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        loadBalancedFetch('/api/admin/overview', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        loadBalancedFetch('/api/admin/teachers', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        loadBalancedFetch('/api/admin/load-balancer', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        loadBalancedFetch('/api/admin/auto-heal', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        loadBalancedFetch('/api/admin/n8n', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      if (configRes.ok) {
        const cData = await configRes.json();
        if (cData.config) {
          setConfig(cData.config);
          if (cData.config.primaryModel) setPrimaryModel(cData.config.primaryModel);
          if (cData.config.fallbackModel) setFallbackModel(cData.config.fallbackModel);
          if (cData.config.lbStrategy) setLbStrategy(cData.config.lbStrategy);
          if (typeof cData.config.maxConcurrentAi === 'number') setMaxConcurrentAi(cData.config.maxConcurrentAi);
        }
      }

      if (metricsRes.ok) {
        const mData = await metricsRes.json();
        if (mData.metrics) setMetrics(mData.metrics);
      }

      if (teachersRes.ok) {
        const tData = await teachersRes.json();
        if (tData.teachers) setTeachers(tData.teachers);
      }

      if (lbRes.ok) {
        const lbData = await lbRes.json();
        if (lbData.telemetry) setLbTelemetry(lbData.telemetry);
      }

      if (healRes.ok) {
        const hData = await healRes.json();
        if (hData.autoHealer) setAutoHealer(hData.autoHealer);
      }

      if (n8nRes.ok) {
        const nData = await n8nRes.json();
        if (nData.settings) {
          setN8nEnabled(Boolean(nData.settings.enabled));
          setN8nWebhookUrl(nData.settings.webhookUrl || '');
          setN8nSecret(nData.settings.secretToken || '');
          setN8nEvents(nData.settings.subscribedEvents || []);
        }
        if (Array.isArray(nData.availableEvents)) setN8nAvailableEvents(nData.availableEvents);
        if (Array.isArray(nData.deliveryLogs)) setN8nLogs(nData.deliveryLogs);
      }
    } catch (err) {
      console.warn('Admin fetch error:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleTeacherAi = async (teacherId: string, currentEnabled: boolean) => {
    setTogglingTeacherId(teacherId);
    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const res = await fetch(`${REALTIME_URL}/api/admin/teachers/${teacherId}/toggle-ai`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ enabled: !currentEnabled }),
      });
      const data = await res.json();
      if (res.ok && data.teacher) {
        setTeachers((prev) =>
          prev.map((t) =>
            t.id === teacherId
              ? {
                  ...t,
                  aiEnabled: data.teacher.aiEnabled,
                  aiRequestStatus: data.teacher.aiRequestStatus ?? t.aiRequestStatus,
                }
              : t
          )
        );
      } else {
        alert(data.error || 'Failed to update teacher AI status.');
      }
    } catch (err: any) {
      alert(err.message || 'Network error.');
    } finally {
      setTogglingTeacherId(null);
    }
  };

  const handleDismissAiRequest = async (teacherId: string) => {
    setTogglingTeacherId(teacherId);
    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const res = await fetch(`${REALTIME_URL}/api/admin/teachers/${teacherId}/dismiss-ai-request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (res.ok) {
        setTeachers((prev) =>
          prev.map((t) => (t.id === teacherId ? { ...t, aiRequestStatus: 'declined' } : t))
        );
      } else {
        alert(data.error || 'Failed to dismiss request.');
      }
    } catch (err: any) {
      alert(err.message || 'Network error.');
    } finally {
      setTogglingTeacherId(null);
    }
  };

  const handleBulkAi = async (enable: boolean) => {
    if (!confirm(`Are you sure you want to ${enable ? 'ENABLE' : 'DISABLE'} AI Quiz Studio for all teachers?`)) return;
    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const res = await fetch(`${REALTIME_URL}/api/admin/teachers/bulk-ai`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ enabled: enable }),
      });
      if (res.ok) {
        setTeachers((prev) => prev.map((t) => ({ ...t, aiEnabled: enable })));
      }
    } catch (err: any) {
      alert(err.message || 'Error updating permissions.');
    }
  };

  useEffect(() => {
    fetchAdminData();
  }, [isAdmin]);

  // ─── Test OpenRouter Key Live ────────────────────────────────────────────────
  const handleTestKey = async () => {
    setIsTesting(true);
    setTestResult(null);
    setSaveMessage(null);

    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const res = await fetch(`${REALTIME_URL}/api/admin/test-openrouter`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          keyToTest: apiKeyInput.trim() || undefined,
        }),
      });

      const data = await res.json();
      setTestResult(data);
      if (res.ok && data.valid) {
        setSaveMessage({
          type: 'success',
          text: '✅ OpenRouter API key is verified, active, and responsive!',
        });
        fetchAdminData();
      } else {
        setSaveMessage({
          type: 'error',
          text: data.error || 'OpenRouter connection failed. Check your API key.',
        });
      }
    } catch (err: any) {
      setTestResult({
        valid: false,
        error: err.message || 'Network error reaching server.',
      });
      setSaveMessage({
        type: 'error',
        text: 'Failed to communicate with ALIX Realtime server.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  // ─── Save Configuration to Cloud Database ────────────────────────────────────
  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveMessage(null);

    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const payload: any = {
        primaryModel,
        fallbackModel,
        lbStrategy,
        maxConcurrentAi,
      };

      if (apiKeyInput.trim()) {
        payload.openrouterKey = apiKeyInput.trim();
      }
      if (apiKeysPoolInput.trim()) {
        payload.apiKeysPool = apiKeysPoolInput.trim();
      }

      const res = await fetch(`${REALTIME_URL}/api/admin/config`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (res.ok) {
        setSaveMessage({
          type: 'success',
          text: '🎉 Configuration saved to MongoDB database! AI Premium Quiz Studio & Load Balancer updated.',
        });
        setApiKeyInput('');
        setApiKeysPoolInput('');
        fetchAdminData();
      } else {
        setSaveMessage({
          type: 'error',
          text: data.error || 'Failed to save configuration.',
        });
      }
    } catch (err: any) {
      setSaveMessage({
        type: 'error',
        text: err.message || 'Network error saving configuration.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateLoadBalancer = async (nextStrategy?: string, nextConcurrency?: number) => {
    setIsUpdatingLb(true);
    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const res = await loadBalancedFetch('/api/admin/load-balancer/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          strategy: nextStrategy || lbStrategy,
          maxConcurrentAi: nextConcurrency ?? maxConcurrentAi,
        }),
      });
      const data = await res.json();
      if (res.ok && data.telemetry) {
        setLbTelemetry(data.telemetry);
        setSaveMessage({
          type: 'success',
          text: `⚡ Load Balancer updated to "${nextStrategy || lbStrategy}" routing.`,
        });
      }
    } catch (err: any) {
      setSaveMessage({ type: 'error', text: err?.message || 'Failed to update load balancer.' });
    } finally {
      setIsUpdatingLb(false);
    }
  };

  const handleResetLoadBalancer = async (flushCache = false) => {
    setIsUpdatingLb(true);
    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const res = await loadBalancedFetch('/api/admin/load-balancer/reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ flushCache }),
      });
      const data = await res.json();
      if (res.ok && data.telemetry) {
        setLbTelemetry(data.telemetry);
        setSaveMessage({ type: 'success', text: data.message });
      }
    } catch (err: any) {
      setSaveMessage({ type: 'error', text: err?.message || 'Failed to reset circuit breakers.' });
    } finally {
      setIsUpdatingLb(false);
    }
  };

  const handleRunAutoHeal = async () => {
    setIsHealing(true);
    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const res = await loadBalancedFetch('/api/admin/auto-heal', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        if (data.telemetry) setLbTelemetry(data.telemetry);
        if (data.autoHealer) setAutoHealer(data.autoHealer);
        if (data.primaryModel) setPrimaryModel(data.primaryModel);
        if (data.fallbackModel) setFallbackModel(data.fallbackModel);
        setSaveMessage({ type: 'success', text: data.message });
      } else {
        setSaveMessage({ type: 'error', text: data.error || 'Auto-heal failed.' });
      }
    } catch (err: any) {
      setSaveMessage({ type: 'error', text: err?.message || 'Auto-heal network error.' });
    } finally {
      setIsHealing(false);
    }
  };

  const handleSaveN8n = async (regenerateSecret = false) => {
    setIsSavingN8n(true);
    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const res = await loadBalancedFetch('/api/admin/n8n', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          enabled: n8nEnabled,
          webhookUrl: n8nWebhookUrl.trim(),
          subscribedEvents: n8nEvents,
          regenerateSecret,
        }),
      });
      const data = await res.json();
      if (res.ok && data.settings) {
        setN8nEnabled(data.settings.enabled);
        setN8nWebhookUrl(data.settings.webhookUrl);
        setN8nSecret(data.settings.secretToken);
        setN8nEvents(data.settings.subscribedEvents);
        setSaveMessage({ type: 'success', text: data.message });
      } else {
        setSaveMessage({ type: 'error', text: data.error || 'Failed to save n8n settings.' });
      }
    } catch (err: any) {
      setSaveMessage({ type: 'error', text: err?.message || 'Error saving n8n settings.' });
    } finally {
      setIsSavingN8n(false);
    }
  };

  const handleTestN8n = async () => {
    setIsTestingN8n(true);
    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const res = await loadBalancedFetch('/api/admin/n8n/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ webhookUrl: n8nWebhookUrl.trim() }),
      });
      const data = await res.json();
      if (Array.isArray(data.deliveryLogs)) setN8nLogs(data.deliveryLogs);
      if (res.ok && data.success) {
        setSaveMessage({ type: 'success', text: `✅ n8n webhook responded HTTP ${data.log?.httpStatus} in ${data.log?.latencyMs}ms!` });
      } else {
        setSaveMessage({ type: 'error', text: data.error || 'n8n test ping failed.' });
      }
    } catch (err: any) {
      setSaveMessage({ type: 'error', text: err?.message || 'Failed to reach n8n webhook.' });
    } finally {
      setIsTestingN8n(false);
    }
  };

  const handleDownloadN8nBlueprint = async () => {
    try {
      const token = localStorage.getItem('alix_auth_token') || '';
      const res = await loadBalancedFetch('/api/admin/n8n/blueprint', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data.blueprint) {
        const blob = new Blob([JSON.stringify(data.blueprint, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'alix-n8n-self-healing-automation.json';
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch {}
  };

  // ─── If User is NOT an Admin: Strict Denial Screen ────────────────────────────
  if (!isAdmin) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F3F4F6]">
        <Navbar />
        <main className="flex-1 max-w-[800px] w-full mx-auto p-4 sm:p-8 flex items-center justify-center">
          <div className="bg-white rounded-3xl p-8 sm:p-10 border border-slate-200 shadow-xl text-center space-y-6 w-full">
            <div className="w-16 h-16 rounded-3xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto shadow-inner">
              <Lock className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <span className="px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-xs font-black uppercase tracking-wider">
                Platform Admin Restricted Area
              </span>
              <h1 className="text-2xl sm:text-3xl font-heading font-black text-slate-900">
                Access Denied: Administrator Privileges Required
              </h1>
              <p className="text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
                Educator accounts do not have access to system API key management and platform governance. Premium AI keys and infrastructure settings are managed exclusively by the Platform Administrator.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-700 max-w-sm mx-auto text-left space-y-1">
              <div><strong>Authorized Account:</strong> rkalixadmin@gmail.com</div>
              <div><strong>Access Level:</strong> Platform Administrator (RKGlobal EdTech)</div>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <Link
                to="/dashboard"
                className="px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 transition-all"
              >
                Return to Dashboard
              </Link>
              <Link
                to="/login"
                className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-heading font-black text-xs shadow-md transition-all active:scale-95"
              >
                Sign In as Platform Admin
              </Link>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  // ─── Verified Admin Screen ──────────────────────────────────────────────────
  return (
    <div className="min-h-screen flex flex-col bg-[#F3F4F6]">
      <Navbar />

      <main className="flex-1 max-w-[1300px] w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Executive Header Banner */}
        <div className="bg-gradient-to-r from-[#200B3B] via-[#331166] to-[#1F0744] rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-purple-800/40 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-xs font-bold text-alix-cyan-300">
                <ShieldCheck className="w-4 h-4 text-cyan-300" />
                <span>RKGlobal EdTech • System Administration</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-heading font-black tracking-tight text-white">
                Platform Admin & AI Gateway Settings
              </h1>
              <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
                Centralized cloud management for platform AI gateway credentials, multi-tier neural failover sequences, and platform metrics. Changes apply instantly across all active lecture sessions with zero server interruption.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="px-4 py-2 rounded-2xl bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg ring-2 ring-amber-300/50">
                <Award className="w-4 h-4 text-slate-950 fill-current" />
                <span>Verified Platform Admin (rkalixadmin@gmail.com)</span>
              </div>
            </div>
          </div>
        </div>

        {/* Live System Metrics Quick Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xl font-heading font-black text-slate-900">
                {metrics ? metrics.totalQuizzes : '...'}
              </div>
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Total Quizzes
              </div>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xl font-heading font-black text-slate-900">
                {metrics ? metrics.totalTeachers : '...'}
              </div>
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Active Educators
              </div>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xl font-heading font-black text-slate-900">
                {metrics ? metrics.totalLiveSessions : '...'}
              </div>
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Live Sessions
              </div>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-50 text-cyan-600 flex items-center justify-center shrink-0">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-heading font-black text-emerald-600 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>MongoDB Active</span>
              </div>
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mt-0.5">
                Cloud Cluster
              </div>
            </div>
          </div>
        </div>

        {/* Status & Feedback Banner */}
        {saveMessage && (
          <div
            className={`p-4 rounded-2xl flex items-center gap-3 text-xs font-bold ${
              saveMessage.type === 'success'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border border-rose-200 text-rose-800'
            }`}
          >
            {saveMessage.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
            )}
            <span>{saveMessage.text}</span>
          </div>
        )}

        {/* Main Configuration Card */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: OpenRouter Secret Key Vault & Model Routing (Col span 8) */}
          <div className="lg:col-span-8 bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Key className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-heading font-black text-slate-900">
                    OpenRouter AI Key Vault
                  </h2>
                  <p className="text-xs text-slate-500">
                    Shared platform key stored in encrypted MongoDB. When configured, all faculty can create AI quizzes without individual keys.
                  </p>
                </div>
              </div>

              {/* Status Pill */}
              <div className="flex items-center gap-2">
                <span
                  className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${
                    config?.isConfigured
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      config?.isConfigured ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
                    }`}
                  />
                  <span>{config?.isConfigured ? 'Gateway Active' : 'Unconfigured'}</span>
                </span>
              </div>
            </div>

            <form onSubmit={handleSaveConfig} className="space-y-6">
              {/* Current Stored Key Display */}
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-500 mb-2">
                  Current Active Key in Database
                </label>
                <div className="flex items-center justify-between p-3.5 bg-slate-50 rounded-2xl border border-slate-200 font-mono text-xs text-slate-700">
                  <span>{config?.maskedKey || 'No database key configured yet'}</span>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">
                    Source: {config?.source || 'None'}
                  </span>
                </div>
                {config?.updatedAt && (
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    Last updated by <strong>{config.updatedBy}</strong> on{' '}
                    {new Date(config.updatedAt).toLocaleDateString()} at{' '}
                    {new Date(config.updatedAt).toLocaleTimeString()}
                  </p>
                )}
              </div>

              {/* Update Key Input */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Enter New / Replacement OpenRouter API Key
                  </label>
                  <span className="text-[11px] text-slate-400">
                    Get keys from{' '}
                    <a
                      href="https://openrouter.ai/keys"
                      target="_blank"
                      rel="noreferrer"
                      className="text-indigo-600 font-bold hover:underline"
                    >
                      openrouter.ai/keys ↗
                    </a>
                  </span>
                </div>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="sk-or-v1-xxxxxxxxxxxxxxxx..."
                    className="w-full px-4 py-3 rounded-2xl bg-white border border-slate-300 text-slate-900 font-mono text-xs outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition-all pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5">
                  If the key runs out of credits or gets revoked, paste your new key here and click <strong>"Save Configuration"</strong>. All live games and teachers update instantaneously with zero server redeployment!
                </p>
              </div>

              {/* Load-Balanced Multi-Key Pool */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Load-Balanced Backup API Key Pool (Optional — One per line)
                  </label>
                  <span className="text-[11px] font-bold text-indigo-600">
                    {config?.poolKeyCount ? `${config.poolKeyCount} Active Key(s) in Pool` : 'Single Key Mode'}
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={apiKeysPoolInput}
                  onChange={(e) => setApiKeysPoolInput(e.target.value)}
                  placeholder="Optional: Paste additional sk-or-v1-... keys (one per line or comma-separated) to distribute AI traffic across keys"
                  className="w-full px-4 py-2.5 rounded-2xl bg-white border border-slate-300 text-slate-900 font-mono text-xs outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition-all"
                />
              </div>

              {/* Model Priority Routing */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-2">
                    Primary Model (Attempted First)
                  </label>
                  <select
                    value={primaryModel}
                    onChange={(e) => setPrimaryModel(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 cursor-pointer"
                  >
                    <option value="google/gemini-2.5-flash-lite">ALIX Ultra-Fast Inference Engine (Recommended)</option>
                    <option value="google/gemini-3.5-flash">ALIX High-Precision Neural Engine</option>
                    <option value="openai/gpt-4o-mini">ALIX Comprehensive Curriculum Engine</option>
                    <option value="x-ai/grok-4.6">ALIX Precision Reasoning Engine</option>
                    <option value="anthropic/claude-haiku-5.5">ALIX Deep Pedagogical Synthesis Engine</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-2">
                    Secondary Fallback (If Primary Fails)
                  </label>
                  <select
                    value={fallbackModel}
                    onChange={(e) => setFallbackModel(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 outline-none focus:border-indigo-600 cursor-pointer"
                  >
                    <option value="openai/gpt-4o-mini">ALIX Comprehensive Curriculum Engine</option>
                    <option value="google/gemini-2.5-flash-lite">ALIX Ultra-Fast Inference Engine</option>
                    <option value="deepseek/deepseek-chat-v3.1">ALIX Adaptive Reasoning Engine</option>
                    <option value="google/gemma-4-31b-it:free">ALIX High-Capacity Backup Engine (Free Tier)</option>
                    <option value="nvidia/nemotron-3.5-super-vl:free">ALIX Multilingual Reasoning Engine (Free Tier)</option>
                  </select>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-100 flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleTestKey}
                  disabled={isTesting}
                  className="btn-tactile-white text-xs px-4 py-2"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`} />
                  <span>{isTesting ? 'Verifying OpenRouter Connection...' : 'Test Connection Live'}</span>
                </button>

                <button
                  type="submit"
                  disabled={isSaving}
                  className="btn-tactile-primary text-xs px-5 py-2.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving to Database...' : 'Save Configuration'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Right: Failover Pipeline & Test Diagnostics (Col span 4) */}
          <div className="lg:col-span-4 space-y-6">
            {/* Live Failover Pipeline Card */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-700">
                <Zap className="w-4 h-4 text-amber-500" />
                <span>Failover Sequence</span>
              </div>

              <div className="space-y-2.5">
                <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 font-bold text-purple-900">
                    <span className="w-5 h-5 rounded-full bg-purple-600 text-white flex items-center justify-center text-[10px]">1</span>
                    <span>ALIX Primary Neural Engine</span>
                  </div>
                  <span className="text-[10px] font-black uppercase text-purple-700">Primary</span>
                </div>

                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 font-bold text-indigo-900">
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[10px]">2</span>
                    <span>ALIX Accelerated Failover Engine</span>
                  </div>
                  <span className="text-[10px] font-black uppercase text-indigo-700">Failover</span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 font-bold text-slate-700">
                    <span className="w-5 h-5 rounded-full bg-slate-600 text-white flex items-center justify-center text-[10px]">3</span>
                    <span>ALIX High-Capacity Backup Engine</span>
                  </div>
                  <span className="text-[10px] font-black uppercase text-slate-500">Backup</span>
                </div>

                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 font-bold text-amber-900">
                    <span className="w-5 h-5 rounded-full bg-amber-600 text-white flex items-center justify-center text-[10px]">4</span>
                    <span>ALIX Pedagogical Engine</span>
                  </div>
                  <span className="text-[10px] font-black uppercase text-amber-700">Heuristic</span>
                </div>
              </div>
            </div>

            {/* Test Results Card */}
            {testResult && testResult.valid && (
              <div className="bg-emerald-50 p-5 rounded-3xl border border-emerald-200 shadow-sm space-y-3 animate-fade-in">
                <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>OpenRouter Key Verified</span>
                </div>

                <div className="space-y-1.5 text-xs text-emerald-950 font-semibold">
                  <div className="flex justify-between">
                    <span className="text-emerald-700 font-normal">Account Label:</span>
                    <span className="font-mono">{testResult.details?.label}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-emerald-700 font-normal">Credit Usage:</span>
                    <span className="font-mono">{testResult.details?.usageUsd}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-emerald-700 font-normal">Spending Limit:</span>
                    <span className="font-mono">{testResult.details?.limit}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-emerald-700 font-normal">Free Tier:</span>
                    <span>{testResult.details?.isFreeTier ? 'Yes (Free)' : 'No (Paid Account)'}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Teacher Quick Launch */}
            <div className="bg-[#1E0B36] text-white p-6 rounded-3xl border border-purple-800/40 shadow-sm space-y-3">
              <h3 className="font-heading font-black text-sm text-white">
                Ready to test AI Quiz Studio?
              </h3>
              <p className="text-xs text-purple-200 leading-relaxed">
                Open the authoring studio to generate curriculum questions from lecture notes or topics.
              </p>
              <Link
                to="/create?ai=true"
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-500 hover:from-purple-400 hover:to-indigo-400 text-white font-heading font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md"
              >
                <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                <span>Open AI Quiz Studio</span>
              </Link>
            </div>
          </div>
        </div>

        {/* ─── ALIX Gateway Load Balancer & Circuit Breaker Telemetry ─────────── */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <GitBranch className="w-5 h-5 text-emerald-600" />
                <h2 className="text-lg font-heading font-black text-slate-900">
                  ALIX Gateway Load Balancer & Node Health
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                  Active
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Distributes AI & API traffic across healthy key slots and neural nodes with automatic circuit breaking, latency scoring, and response caching.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={fetchAdminData}
                className="btn-tactile-white text-xs px-3 py-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh Telemetry</span>
              </button>
              <button
                type="button"
                disabled={isHealing}
                onClick={handleRunAutoHeal}
                className="btn-tactile-green text-xs px-3 py-1.5"
              >
                <Wrench className={`w-3.5 h-3.5 ${isHealing ? 'animate-spin' : ''}`} />
                <span>{isHealing ? 'Syncing & Healing...' : 'Auto-Heal Models Now'}</span>
              </button>
              <button
                type="button"
                disabled={isUpdatingLb}
                onClick={() => handleResetLoadBalancer(true)}
                className="btn-tactile-primary text-xs px-3 py-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Circuits & Cache</span>
              </button>
            </div>
          </div>

          {/* Routing Controls & Global Metrics */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Load Balancing Strategy
              </label>
              <select
                value={lbStrategy}
                onChange={(e) => {
                  const val = e.target.value;
                  setLbStrategy(val);
                  handleUpdateLoadBalancer(val, maxConcurrentAi);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 outline-none focus:border-indigo-600 cursor-pointer"
              >
                <option value="weighted_latency">Weighted Latency (Adaptive)</option>
                <option value="round_robin">Round Robin</option>
                <option value="least_connections">Least Connections</option>
                <option value="priority_failover">Strict Priority Failover</option>
              </select>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                Active Worker Node / Concurrency
              </div>
              <div className="text-sm font-mono font-black text-slate-900 truncate">
                {lbTelemetry?.nodeId || 'alix-gw-active'}
              </div>
              <div className="text-xs font-bold text-indigo-700">
                In-Flight AI: {lbTelemetry?.activeAiRequests ?? 0} / {lbTelemetry?.maxConcurrentAi ?? maxConcurrentAi}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                Gateway Traffic & Failovers
              </div>
              <div className="text-sm font-heading font-black text-slate-900">
                {lbTelemetry?.http?.totalRequests ?? 0} HTTP • {lbTelemetry?.aiGateway?.totalDispatches ?? 0} AI
              </div>
              <div className="text-xs font-bold text-emerald-700">
                Failovers: {lbTelemetry?.aiGateway?.totalFailovers ?? 0} • Avg {lbTelemetry?.http?.avgLatencyMs ?? 0}ms
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                Response Cache & Key Slots
              </div>
              <div className="text-sm font-heading font-black text-slate-900">
                {lbTelemetry?.aiGateway?.cacheHits ?? 0} Cache Hits ({lbTelemetry?.aiGateway?.cacheSize ?? 0} entries)
              </div>
              <div className="text-xs font-bold text-purple-700">
                {lbTelemetry?.keyPool?.length ?? config?.poolKeyCount ?? 0} Key Slot(s) Pooled
              </div>
            </div>
          </div>

          {/* Model Worker Nodes Table */}
          {lbTelemetry?.modelNodes && (
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-black uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="py-2.5 px-4">Engine Node</th>
                    <th className="py-2.5 px-4">Tier</th>
                    <th className="py-2.5 px-4">Circuit State</th>
                    <th className="py-2.5 px-4">Avg Latency</th>
                    <th className="py-2.5 px-4 text-right">Requests (OK / Fail)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lbTelemetry.modelNodes.map((node: any, idx: number) => (
                    <tr key={node.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-slate-900">{node.brandName}</div>
                        <div className="text-[10px] font-mono text-slate-400">worker-node-{idx + 1}</div>
                        {node.lastError && (
                          <div className="text-[10px] font-mono text-rose-600 mt-0.5 truncate max-w-xs" title={node.lastError}>
                            {node.lastError}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 uppercase text-[10px] font-black text-slate-600">
                        {node.tier}
                      </td>
                      <td className="py-2.5 px-4">
                        {node.circuitState === 'closed' ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                            ● Healthy
                          </span>
                        ) : node.circuitState === 'half_open' ? (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black uppercase">
                            ◐ Probing
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-black uppercase">
                            ✕ Cooldown ({node.cooldownRemainingSec}s)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700">
                        {typeof node.avgLatencyMs === 'number' ? `${node.avgLatencyMs} ms` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono">
                        <span className="font-bold text-slate-900">{node.totalRequests}</span>{' '}
                        <span className="text-emerald-600">({node.successCount}</span> /{' '}
                        <span className="text-rose-600">{node.failureCount})</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Self-Healer Live Sync & Replacement History */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-black text-slate-800 uppercase tracking-wider text-[11px]">
                Self-Healing Registry Sync
              </span>
              <span className="text-[11px] font-mono text-slate-500">
                {autoHealer?.lastSyncAt
                  ? `Last verified ${new Date(autoHealer.lastSyncAt).toLocaleTimeString()} • ${autoHealer.liveCatalogCount} live registry models`
                  : 'Runs automatically on boot, every 6h, and on any HTTP 404'}
              </span>
            </div>
            {autoHealer?.history?.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {autoHealer.history.slice(0, 4).map((h: any) => (
                  <div key={h.id} className="text-[11px] font-mono bg-white border border-slate-200 rounded-xl px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <span className="text-rose-600 line-through mr-2">{h.deadModel}</span>
                      <span className="text-emerald-700 font-bold">➔ {h.replacementModel}</span>
                    </span>
                    <span className="text-slate-400">
                      {h.trigger} • {new Date(h.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ─── n8n Workflow Automation & Self-Healing Bridge ─────────────────── */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <Workflow className="w-5 h-5 text-orange-600" />
                <h2 className="text-lg font-heading font-black text-slate-900">
                  n8n Workflow Automation & Self-Healing Bridge
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    n8nEnabled && n8nWebhookUrl
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {n8nEnabled && n8nWebhookUrl ? 'Connected' : 'Ready to Connect'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Stream real-time ALIX events (deprecated model alerts, quiz completions, attendance, rosters) to n8n and allow n8n cron workflows to sync & heal ALIX automatically.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadN8nBlueprint}
                className="btn-tactile-white text-xs px-3 py-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download n8n Workflow (.json)</span>
              </button>
              <button
                type="button"
                disabled={isTestingN8n || !n8nWebhookUrl.trim()}
                onClick={handleTestN8n}
                className="btn-tactile-blue text-xs px-3 py-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isTestingN8n ? 'Pinging...' : 'Test Webhook'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Outbound n8n Webhook Configuration */}
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                <div>
                  <div className="text-xs font-black text-slate-900">Outbound Event Streaming</div>
                  <div className="text-[11px] text-slate-500">Dispatch signed JSON webhooks to your n8n workflow</div>
                </div>
                <button
                  type="button"
                  onClick={() => setN8nEnabled((v) => !v)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer transition-all ${
                    n8nEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'
                  }`}
                >
                  {n8nEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>

              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1.5">
                  n8n Webhook Trigger URL
                </label>
                <input
                  type="url"
                  value={n8nWebhookUrl}
                  onChange={(e) => setN8nWebhookUrl(e.target.value)}
                  placeholder="https://your-n8n-instance.app.n8n.cloud/webhook/alix-platform-events"
                  className="w-full px-4 py-2.5 rounded-xl bg-white border border-slate-300 font-mono text-xs text-slate-900 outline-none focus:border-indigo-600"
                />
              </div>

              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1.5">
                  Subscribed Automation Events
                </label>
                <div className="flex flex-wrap gap-2">
                  {(n8nAvailableEvents.length > 0
                    ? n8nAvailableEvents
                    : ['ai.model_deprecated', 'ai.model_healed', 'ai.gateway_failover', 'ai.quiz_generated', 'session.completed', 'roster.uploaded']
                  ).map((evt) => {
                    const active = n8nEvents.includes(evt);
                    return (
                      <button
                        key={evt}
                        type="button"
                        onClick={() =>
                          setN8nEvents((prev) =>
                            prev.includes(evt) ? prev.filter((x) => x !== evt) : [...prev, evt]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border cursor-pointer transition-all ${
                          active
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
                            : 'bg-white border-slate-200 text-slate-500'
                        }`}
                      >
                        {active ? '✓ ' : ''}{evt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                disabled={isSavingN8n}
                onClick={() => handleSaveN8n(false)}
                className="btn-tactile-primary text-xs px-4 py-2"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingN8n ? 'Saving n8n Config...' : 'Save n8n Configuration'}</span>
              </button>
            </div>

            {/* Inbound n8n API & Signing Secret */}
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Inbound n8n Secret (X-ALIX-N8N-Secret)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => n8nSecret && navigator.clipboard?.writeText(n8nSecret)}
                      className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100 flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveN8n(true)}
                      className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Rotate
                    </button>
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white border border-slate-200 font-mono text-[11px] text-slate-800 break-all">
                  {n8nSecret || 'Click Save n8n Configuration to generate secret'}
                </div>
                <div className="text-[11px] text-slate-500 space-y-1 pt-1">
                  <div><strong>Auto-Heal Sync Endpoint:</strong> <code className="text-indigo-700">POST {REALTIME_URL}/api/n8n/sync-models</code></div>
                  <div><strong>Quiz Automation Endpoint:</strong> <code className="text-indigo-700">POST {REALTIME_URL}/api/n8n/generate-quiz</code></div>
                  <div><strong>Health Poll Endpoint:</strong> <code className="text-indigo-700">GET {REALTIME_URL}/api/n8n/health</code></div>
                </div>
              </div>

              {/* Recent n8n Webhook Deliveries */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                  Recent n8n Webhook Deliveries
                </div>
                {n8nLogs.length === 0 ? (
                  <div className="text-xs text-slate-400 italic">No webhook events dispatched yet in this server cycle.</div>
                ) : (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {n8nLogs.slice(0, 8).map((log: any) => (
                      <div key={log.id} className="text-[11px] font-mono bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">{log.event}</span>
                        <span className={log.status === 'delivered' ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}>
                          {log.status === 'delivered' ? `HTTP ${log.httpStatus} (${log.latencyMs}ms)` : log.error || 'Failed'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ─── Educator AI Studio Licensing & Access Controls ──────────────────── */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
          {/* Pending AI Access Requests Queue */}
          {teachers.some((t) => t.aiRequestStatus === 'pending' && !t.aiEnabled && t.role !== 'admin') && (
            <div className="p-5 rounded-2xl bg-amber-50 border-2 border-amber-300 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-600" />
                  <h3 className="text-sm font-heading font-black text-amber-950">
                    Pending AI License Requests (
                    {teachers.filter((t) => t.aiRequestStatus === 'pending' && !t.aiEnabled && t.role !== 'admin').length})
                  </h3>
                </div>
                <span className="text-[11px] font-semibold text-amber-800">
                  Notifications routed to <strong className="font-mono">rkalixadmin@gmail.com</strong>
                </span>
              </div>

              <div className="space-y-2.5">
                {teachers
                  .filter((t) => t.aiRequestStatus === 'pending' && !t.aiEnabled && t.role !== 'admin')
                  .map((reqTeacher) => (
                    <div
                      key={reqTeacher.id}
                      className="p-3.5 rounded-xl bg-white border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-black text-slate-900 flex items-center gap-2 flex-wrap">
                          <span>{reqTeacher.name}</span>
                          <span className="font-mono font-normal text-slate-500">{reqTeacher.email}</span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {reqTeacher.institution || 'Academic Institution'} • {reqTeacher.department || 'Faculty'}
                          {reqTeacher.aiRequestedAt && (
                            <span className="text-slate-400">
                              {' '}
                              • Requested {new Date(reqTeacher.aiRequestedAt).toLocaleString()}
                            </span>
                          )}
                        </div>
                        {reqTeacher.aiRequestNote && (
                          <div className="text-[11px] text-purple-900 bg-purple-50 border border-purple-100 rounded-lg px-2.5 py-1 mt-1 inline-block">
                            Note: "{reqTeacher.aiRequestNote}"
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={togglingTeacherId === reqTeacher.id}
                          onClick={() => handleToggleTeacherAi(reqTeacher.id, false)}
                          className="btn-tactile-green text-xs px-3 py-1.5"
                        >
                          {togglingTeacherId === reqTeacher.id ? 'Approving...' : 'Approve & Grant AI'}
                        </button>
                        <button
                          type="button"
                          disabled={togglingTeacherId === reqTeacher.id}
                          onClick={() => handleDismissAiRequest(reqTeacher.id)}
                          className="btn-tactile-white text-xs px-3 py-1.5"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-indigo-600" />
                <h2 className="text-lg font-heading font-black text-slate-900">
                  Educator Accounts & AI Studio Licensing
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-black uppercase">
                  Monetization & Quota Control
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                AI Studio is a Premium feature. Only educators with active licenses enabled below can generate questions using the platform ALIX AI gateway.
              </p>
            </div>

            {/* Bulk Controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleBulkAi(true)}
                className="btn-tactile-green text-xs px-3 py-1.5"
              >
                Enable All
              </button>
              <button
                type="button"
                onClick={() => handleBulkAi(false)}
                className="btn-tactile-red text-xs px-3 py-1.5"
              >
                Disable All
              </button>
            </div>
          </div>

          {/* Search Box */}
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <input
              type="text"
              value={teacherSearch}
              onChange={(e) => setTeacherSearch(e.target.value)}
              placeholder="Search educators by name, email, or department..."
              className="px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs outline-none focus:border-indigo-600 w-full sm:w-80"
            />
            <div className="text-xs text-slate-400">
              Showing{' '}
              <strong>
                {
                  teachers.filter(
                    (t) =>
                      t.name.toLowerCase().includes(teacherSearch.toLowerCase()) ||
                      t.email.toLowerCase().includes(teacherSearch.toLowerCase()) ||
                      (t.department || '').toLowerCase().includes(teacherSearch.toLowerCase())
                  ).length
                }
              </strong>{' '}
              of {teachers.length} registered educators
            </div>
          </div>

          {/* Teachers List Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-black uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-3 px-4">Educator Profile</th>
                  <th className="py-3 px-4">Institution / Department</th>
                  <th className="py-3 px-4">Account Role</th>
                  <th className="py-3 px-4">AI Studio Access</th>
                  <th className="py-3 px-4 text-right">License Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {teachers
                  .filter(
                    (t) =>
                      t.name.toLowerCase().includes(teacherSearch.toLowerCase()) ||
                      t.email.toLowerCase().includes(teacherSearch.toLowerCase()) ||
                      (t.department || '').toLowerCase().includes(teacherSearch.toLowerCase())
                  )
                  .map((t) => {
                    const isSuperAdmin = t.role === 'admin';
                    const isToggling = togglingTeacherId === t.id;

                    return (
                      <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{t.name}</div>
                          <div className="text-[11px] text-slate-400 font-mono">{t.email}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          <div>{t.institution || 'Academic Institution'}</div>
                          <div className="text-[11px] text-slate-400">{t.department || 'Faculty'}</div>
                        </td>
                        <td className="py-3 px-4">
                          {isSuperAdmin ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-black text-[10px] uppercase">
                              Platform Admin
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold text-[10px]">
                              Educator
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {isSuperAdmin || t.aiEnabled ? (
                            <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-black text-[10px] uppercase tracking-wider flex items-center gap-1 w-fit">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                              <span>👑 Premium Active</span>
                            </span>
                          ) : t.aiRequestStatus === 'pending' ? (
                            <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-black text-[10px] uppercase tracking-wider w-fit block border border-amber-300">
                              ⏳ Requested AI Access
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 font-bold text-[10px] uppercase tracking-wider w-fit block">
                              🔒 Inactive / Free Tier
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isSuperAdmin ? (
                            <span className="text-[11px] text-slate-400 italic">Always Active</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleToggleTeacherAi(t.id, t.aiEnabled)}
                              disabled={isToggling}
                              className={`${
                                t.aiEnabled ? 'btn-tactile-red' : 'btn-tactile-green'
                              } text-xs px-3 py-1.5`}
                            >
                              {isToggling
                                ? 'Updating...'
                                : t.aiEnabled
                                ? 'Revoke AI License'
                                : 'Grant AI License'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default AdminPage;
