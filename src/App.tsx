import { AppShell } from './app/AppShell';
import { LoadingScreen } from './components/ui/LoadingScreen';
import { ToastStack } from './components/ui/ToastStack';
import { LoginScreen } from './features/auth/LoginScreen';
import { SetupScreen } from './features/setup/SetupScreen';
import { useAppController } from './hooks/useAppController';
import { FeaturesContext } from './hooks/useFeatures';

export default function App() {
  const controller = useAppController();
  const { data, toasts, dismiss, needsSetup, handleLogin } = controller;
  const { currentUser, authLoading, isServerAnswering, accounts } = data.accounts;

  if (authLoading) {
    return <LoadingScreen note={isServerAnswering ? undefined : 'Yotsuba does not answer yet'} />;
  }

  if (!currentUser) {
    return (
      <>
        <LoginScreen onLogin={handleLogin} />
        <ToastStack toasts={toasts} onDismiss={dismiss} />
      </>
    );
  }

  if (needsSetup) {
    return (
      <FeaturesContext.Provider value={data.features}>
        <SetupScreen
          settings={data.general.settings}
          choices={data.general.choices}
          saving={data.general.saving}
          onLoadChoices={data.general.loadChoices}
          onLibrariesChanged={data.general.reloadLibraries}
          onServicesChanged={data.handleHostChanged}
          serviceHealth={data.system.services}
          onUpdate={data.general.updateSettings}
          items={data.items}
          accounts={accounts}
        />
        <ToastStack toasts={toasts} onDismiss={dismiss} />
      </FeaturesContext.Provider>
    );
  }

  return <AppShell controller={controller} currentUser={currentUser} />;
}
