import { useState } from 'react';
import { CheckCircle2, Info, AlertTriangle } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { useAdBlockStore } from './hooks/useAdBlockStore';
import { HomePage } from './pages/HomePage';
import { NetworkFilterPage } from './pages/NetworkFilterPage';
import { SplashAdPage } from './pages/SplashAdPage';
import { RulesCenterPage } from './pages/RulesCenterPage';
import { LogsPage } from './pages/LogsPage';
import { SettingsPage } from './pages/SettingsPage';
import type { AppTab, ThemeMode } from './types/adblock';

const THEME_ORDER: ThemeMode[] = ['system', 'light', 'dark'];

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [rulesInitialSection, setRulesInitialSection] = useState<'subscriptions' | 'local'>(
    'subscriptions',
  );
  const store = useAdBlockStore();

  const handleCycleTheme = () => {
    const idx = THEME_ORDER.indexOf(store.state.settings.themeMode);
    const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    store.updateSettings({ themeMode: next });
  };

  const handleSelectTab = (tab: AppTab) => {
    if (tab === 'rules' && activeTab !== 'rules') {
      setRulesInitialSection('subscriptions');
    }
    setActiveTab(tab);
  };

  const handleOpenRulesFromSplash = () => {
    setRulesInitialSection('local');
    setActiveTab('rules');
  };

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        themeMode={store.state.settings.themeMode}
        onCycleTheme={handleCycleTheme}
      >
        {activeTab === 'home' ? (
          <HomePage
            settings={store.state.settings}
            stats={{
              todayBlocked: store.stats.todayBlocked,
              totalBlocked: store.stats.totalBlocked,
              localSplashRuleCount: store.stats.localSplashRuleCount,
              subscriptionRuleCount: store.stats.subscriptionRuleCount,
              totalActiveRules: store.stats.totalActiveRules,
              currentUpstreamDisplay: store.stats.currentUpstreamDisplay,
            }}
            moduleHealth={store.moduleHealth}
            filteringAlerts={store.filteringAlerts}
            networkState={store.networkState}
            lastHealthCheckAt={store.lastHealthCheckAt}
            realStatsReport={store.realStatsReport}
            recentLogs={store.state.logs}
            onToggleAllProtection={store.toggleAllProtection}
            onRunHealthCheck={store.runHealthCheck}
            onNavigate={handleSelectTab}
          />
        ) : null}

        {activeTab === 'network' ? (
          <NetworkFilterPage
            settings={store.state.settings}
            stats={{
              dnsTotalQueries: store.stats.dnsTotalQueries,
              dnsBlocked: store.stats.dnsBlocked,
              dnsAllowed: store.stats.dnsAllowed,
              currentUpstreamDisplay: store.stats.currentUpstreamDisplay,
              currentUpstreamEndpoint: store.stats.currentUpstreamEndpoint,
              compiledRuleStats: store.stats.compiledRuleStats,
            }}
            blacklist={store.state.dnsBlacklist}
            whitelist={store.state.dnsWhitelist}
            onUpdateSettings={store.updateSettings}
            onAddDnsEntry={store.addDnsEntry}
            onToggleDnsEntry={store.toggleDnsEntry}
            onRemoveDnsEntry={store.removeDnsEntry}
            onRunDnsQuery={store.runDnsQuery}
            onNotify={store.showToast}
          />
        ) : null}

        {activeTab === 'splash' ? (
          <SplashAdPage
            settings={store.state.settings}
            localRules={store.state.localRules}
            pendingSplash={store.pendingSplash}
            stats={{
              localSplashRuleCount: store.stats.localSplashRuleCount,
              enabledSplashRuleCount: store.stats.enabledSplashRuleCount,
              exactSplashRuleCount: store.stats.exactSplashRuleCount,
              testedSplashRuleCount: store.stats.testedSplashRuleCount,
              splashSkippedReal: store.stats.splashSkippedReal,
              splashLogs: store.stats.splashLogs,
            }}
            onUpdateSettings={store.updateSettings}
            onStopServiceImmediately={store.stopSplashServiceImmediately}
            onAddAuthorizedPackage={store.addAuthorizedPackage}
            onRemoveAuthorizedPackage={store.removeAuthorizedPackage}
            onMarkRuleTested={store.markRuleTested}
            onEvaluateVerification={store.evaluateSplashVerificationEvent}
            onConfirmPending={store.confirmPendingSplash}
            onDismissPending={store.dismissPendingSplash}
            onOpenRules={handleOpenRulesFromSplash}
            onNotify={store.showToast}
          />
        ) : null}

        {activeTab === 'rules' ? (
          <RulesCenterPage
            key={rulesInitialSection}
            settings={store.state.settings}
            subscriptions={store.state.subscriptions}
            localRules={store.state.localRules}
            ruleConflicts={store.ruleConflicts}
            initialSection={rulesInitialSection}
            onUpdateSettings={store.updateSettings}
            onAddRemoteSubscription={store.addRemoteSubscription}
            onImportSubscriptionContent={store.importSubscriptionContent}
            onToggleSubscription={store.toggleSubscription}
            onDeleteSubscription={store.deleteSubscription}
            onRefreshSubscription={store.refreshSubscription}
            onRefreshAllSubscriptions={store.refreshAllSubscriptions}
            onAddLocalRule={store.addLocalRule}
            onUpdateLocalRule={store.updateLocalRule}
            onToggleLocalRule={store.toggleLocalRule}
            onDeleteLocalRule={store.deleteLocalRule}
          />
        ) : null}

        {activeTab === 'logs' ? (
          <LogsPage
            logs={store.state.logs}
            report={store.realStatsReport}
            onExportCsv={store.exportLogsCsv}
            onClearLogs={store.clearLogs}
          />
        ) : null}

        {activeTab === 'settings' ? (
          <SettingsPage
            settings={store.state.settings}
            networkState={store.networkState}
            onUpdateSettings={store.updateSettings}
            onRefreshAllSubscriptions={store.refreshAllSubscriptions}
            onRunHealthCheck={store.runHealthCheck}
            onExportBackup={store.exportBackup}
            onResetAllData={store.resetAllData}
            onNotify={store.showToast}
          />
        ) : null}
      </AppShell>

      {/* Non-blocking Toast Feedback */}
      {store.toast ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:bottom-6"
        >
          <button
            type="button"
            onClick={store.dismissToast}
            className="pointer-events-auto flex max-w-md items-center gap-2 rounded-xl border border-[#27382e] bg-[#132018]/95 px-4 py-2.5 text-left text-xs font-medium text-[#ecf3ee] shadow-lg backdrop-blur-sm dark:border-[#30473a] dark:bg-[#192b21]/95"
          >
            {store.toast.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4ade80]" />
            ) : store.toast.tone === 'warning' ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#fbbf24]" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-[#86efac]" />
            )}
            <span>{store.toast.message}</span>
          </button>
        </div>
      ) : null}
    </>
  );
}

export default App;
