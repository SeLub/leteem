import { useEffect, useState, type ReactNode } from 'react';

import { Button } from '@leteem/ui-kit/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@leteem/ui-kit/ui/avatar';
import { Switch } from '@leteem/ui-kit/ui/switch';
import { Toaster, toast } from '@leteem/ui-kit/ui/sonner';
import { ResponsiveModal } from '@leteem/ui-kit/ui/responsive-modal';

import { MessageInput } from '@leteem/ui-kit/components/message-input';
import { MessageList } from '@leteem/ui-kit/components/message-list';
import { MessageStatusIcon, type MessageStatus } from '@leteem/ui-kit/components/message-status';
import { MethodSelection } from '@leteem/ui-kit/components/auth/method-selection';
import { ThemeSelectorModal } from '@leteem/ui-kit/components/theme-selector-modal';
import { HelpSupportModal } from '@leteem/ui-kit/components/help-support-modal';
import { AccountRecoveredModal } from '@leteem/ui-kit/components/modals/account-recovered-modal';

import { ThemeContext, type Theme } from '@leteem/ui-kit/hooks/theme-context';

const THEMES: Theme[] = ['besafe', 'leteem', 'minimal'];
const STATUSES: MessageStatus[] = ['sending', 'sent', 'delivered', 'read'];

type Msg = { id: string; text: string; isOwn?: boolean; fromUserId?: string };

const INITIAL_MESSAGES: Msg[] = [
  { id: '1', text: 'Hey! This is the @leteem/ui-kit playground.', isOwn: false, fromUserId: 'alice' },
  { id: '2', text: 'MessageList is a pure feature component — no app coupling.', isOwn: true },
  { id: '3', text: 'Themes, primitives, and screens all live in the kit.', isOwn: false, fromUserId: 'alice' },
];

/** Mock ThemeProvider — the real one (frontend/app/hooks/use-theme.tsx) is app-coupled
 *  via useProfileSettings; here we just apply data-theme + .dark to <html>. */
function MockThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('leteem');
  const [dark, setDark] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  const setTheme = (t: Theme) => {
    setThemeState(t);
    toast.success(`Theme set to "${t}"`);
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      <div className="min-h-screen bg-background text-foreground">
        <header className="border-b bg-card/50 backdrop-blur sticky top-0 z-20">
          <div className="mx-auto max-w-5xl px-4 py-3 flex items-center gap-3 flex-wrap">
            <h1 className="text-lg font-semibold mr-auto">@leteem/ui-kit playground</h1>
            <span className="text-xs text-muted-foreground">theme:</span>
            <div className="flex gap-1">
              {THEMES.map((t) => (
                <Button
                  key={t}
                  size="sm"
                  variant={theme === t ? 'default' : 'outline'}
                  onClick={() => setTheme(t)}
                >
                  {t}
                </Button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs">
              dark
              <Switch checked={dark} onCheckedChange={setDark} />
            </label>
          </div>
        </header>

        <main className="mx-auto max-w-5xl px-4 py-6 space-y-8">{children}</main>
      </div>
    </ThemeContext.Provider>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">{title}</h2>
      <div className="rounded-lg border bg-card p-4 space-y-4">{children}</div>
    </section>
  );
}

function Primitives() {
  const [modalOpen, setModalOpen] = useState(false);
  const [switched, setSwitched] = useState(true);
  const variants = ['default', 'secondary', 'destructive', 'outline', 'ghost', 'link'] as const;
  const sizes = ['sm', 'default', 'lg'] as const;
  return (
    <Section title="Primitives (ui/*)">
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">Button — variants</p>
        <div className="flex flex-wrap gap-2">
          {variants.map((v) => (
            <Button key={v} variant={v} onClick={() => toast(`Clicked ${v}`)}>{v}</Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground mt-2">Button — sizes</p>
        <div className="flex flex-wrap items-center gap-2">
          {sizes.map((s) => (
            <Button key={s} size={s} variant="secondary">size {s}</Button>
          ))}
          <Button size="icon" variant="outline" aria-label="icon">A</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 pt-2 border-t">
        <div className="flex items-center gap-2">
          <Avatar>
            <AvatarImage src="https://placehold.co/40" alt="avatar" />
            <AvatarFallback>UI</AvatarFallback>
          </Avatar>
          <span className="text-sm">Avatar</span>
        </div>
        <label className="flex items-center gap-2 text-sm">
          Switch
          <Switch checked={switched} onCheckedChange={setSwitched} />
        </label>
        <Button variant="outline" onClick={() => setModalOpen(true)}>Open ResponsiveModal</Button>
      </div>
      <ResponsiveModal isOpen={modalOpen} onClose={() => setModalOpen(false)} title="Responsive modal">
        <p className="text-sm text-muted-foreground">
          A bottom-sheet on mobile, a centered dialog on desktop. Rendered via the kit&apos;s
          ResponsiveModal primitive.
        </p>
      </ResponsiveModal>
    </Section>
  );
}

function Messaging() {
  const [messages, setMessages] = useState<Msg[]>(INITIAL_MESSAGES);
  return (
    <Section title="Messaging features (components/*)">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">MessageInput</p>
          <MessageInput
            onSendMessage={(text) => {
              setMessages((m) => [...m, { id: String(Date.now()), text, isOwn: true }]);
              toast.success('Message sent');
            }}
          />
          <p className="text-xs text-muted-foreground pt-2">MessageStatusIcon</p>
          <div className="flex items-center gap-4">
            {STATUSES.map((s) => (
              <div key={s} className="flex items-center gap-1 text-sm">
                <MessageStatusIcon status={s} isOwn />
                <span className="text-muted-foreground">{s}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="h-72 rounded-md border overflow-hidden bg-background">
          <MessageList messages={messages} />
        </div>
      </div>
    </Section>
  );
}

function AuthAndModals() {
  const [themeModal, setThemeModal] = useState(false);
  const [helpModal, setHelpModal] = useState(false);
  const [recoveredModal, setRecoveredModal] = useState(false);
  return (
    <Section title="Auth screens & modals (components/auth/*, components/modals/*)">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">MethodSelection</p>
          <MethodSelection
            onSelectCloud={() => toast('Selected cloud custody')}
            onSelectSelfCustody={() => toast('Selected self-custody')}
          />
        </div>
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">Modals</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setThemeModal(true)}>ThemeSelectorModal</Button>
            <Button variant="outline" onClick={() => setHelpModal(true)}>HelpSupportModal</Button>
            <Button variant="outline" onClick={() => setRecoveredModal(true)}>AccountRecoveredModal</Button>
          </div>
        </div>
      </div>
      <ThemeSelectorModal isOpen={themeModal} onClose={() => setThemeModal(false)} />
      <HelpSupportModal isOpen={helpModal} onClose={() => setHelpModal(false)} />
      <AccountRecoveredModal isOpen={recoveredModal} onClose={() => setRecoveredModal(false)} />
    </Section>
  );
}

export default function App() {
  return (
    <MockThemeProvider>
      <Primitives />
      <Messaging />
      <AuthAndModals />
      <Toaster richColors position="bottom-right" />
    </MockThemeProvider>
  );
}
