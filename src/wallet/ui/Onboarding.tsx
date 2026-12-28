import { useMemo, useState } from "react";
import { enterDemo } from "../../demo/demo";
import { ArrowLeft, Check, Copy, Download, Eye, EyeOff, KeyRound, Loader2, Plus, ShieldAlert, Play } from "lucide-react";
import { useWallet } from "../WalletProvider";
import { isValidMnemonic, isValidPrivateKey, newMnemonic } from "../keys";
import { copySecret } from "../../lib/clipboard";

type Step = "welcome" | "create-password" | "create-phrase" | "import-secret" | "import-password";

export function PasswordFields({
  password,
  confirm,
  setPassword,
  setConfirm,
}: {
  password: string;
  confirm: string;
  setPassword: (v: string) => void;
  setConfirm: (v: string) => void;
}) {
  const [show, setShow] = useState(false);
  const tooShort = password.length > 0 && password.length < 8;
  const mismatch = confirm.length > 0 && confirm !== password;
  return (
    <div className="space-y-3">
      <div className="relative">
        <input
          type={show ? "text" : "password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="New password (min 8 characters)"
          className="w-full rounded-xl border bg-background/50 px-3 py-3 pr-10 outline-none focus:border-primary"
          autoFocus
        />
        <button type="button" onClick={() => setShow(!show)} className="absolute top-3 right-3 text-muted-foreground" aria-label="Show password">
          {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      </div>
      <input
        type={show ? "text" : "password"}
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        placeholder="Confirm password"
        className="w-full rounded-xl border bg-background/50 px-3 py-3 outline-none focus:border-primary"
      />
      {(tooShort || mismatch) && <p className="text-xs text-destructive-foreground">{tooShort ? "Use at least 8 characters" : "Passwords don't match"}</p>}
      <p className="text-xs text-muted-foreground">This password unlocks Suish on this device only. It can't recover your wallet — your recovery phrase does.</p>
    </div>
  );
}

export function Onboarding() {
  const wallet = useWallet();
  const [step, setStep] = useState<Step>("welcome");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [mnemonic] = useState(newMnemonic);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [importMode, setImportMode] = useState<"phrase" | "key">("phrase");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passwordOk = password.length >= 8 && password === confirm;
  const secretOk = useMemo(() => (importMode === "phrase" ? isValidMnemonic(secret) : isValidPrivateKey(secret)), [importMode, secret]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const back = (to: Step) => (
    <button onClick={() => setStep(to)} className="mb-4 flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Back
    </button>
  );

  const primaryBtn = "flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40";

  if (step === "welcome") {
    return (
      <div className="flex flex-col items-center py-10 text-center">
        <img src="/brand/suish-coin.svg" width={104} height={104} alt="Suish" className="mb-6 drop-shadow-[0_10px_40px_rgba(56,189,248,0.45)]" />
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
          Swish your <span className="text-primary">Sui</span>.
        </h1>
        <p className="mt-4 max-w-sm text-muted-foreground">Your own Sui wallet: hold, send, swap, trade perps, earn and play — all in one place.</p>
        <div className="mt-10 w-full max-w-sm space-y-3">
          <button onClick={() => setStep("create-password")} className={primaryBtn}>
            <Plus className="h-5 w-5" /> Create a new wallet
          </button>
          <button onClick={() => setStep("import-secret")} className="flex w-full items-center justify-center gap-2 rounded-xl border bg-card py-3 font-semibold">
            <Download className="h-5 w-5" /> I already have a wallet
          </button>
          <button onClick={enterDemo} className="flex w-full items-center justify-center gap-2 py-2 text-sm font-semibold text-primary">
            <Play className="h-4 w-4" /> Try the demo, no money needed
          </button>
        </div>
        <p className="mt-8 max-w-xs text-xs text-muted-foreground">Self-custody: your keys are encrypted and stored only on this device. Suish never sees them.</p>
      </div>
    );
  }

  if (step === "create-password") {
    return (
      <div className="mx-auto max-w-sm">
        {back("welcome")}
        <h2 className="mb-1 text-2xl font-bold">Create a password</h2>
        <p className="mb-5 text-sm text-muted-foreground">You'll use it to unlock Suish.</p>
        <PasswordFields password={password} confirm={confirm} setPassword={setPassword} setConfirm={setConfirm} />
        <button disabled={!passwordOk} onClick={() => setStep("create-phrase")} className={`${primaryBtn} mt-6`}>
          Continue
        </button>
      </div>
    );
  }

  if (step === "create-phrase") {
    const words = mnemonic.split(" ");
    return (
      <div className="mx-auto max-w-sm">
        {back("create-password")}
        <h2 className="mb-1 text-2xl font-bold">Your recovery phrase</h2>
        <p className="mb-4 text-sm text-muted-foreground">Write these 12 words down in order and keep them somewhere safe. They're the only way to recover your wallet.</p>
        <div className="mb-3 flex items-start gap-2 rounded-xl bg-accent p-3 text-xs text-amber-300">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          Never share this phrase. Anyone with it can take your funds.
        </div>
        <ol className="grid grid-cols-3 gap-2 rounded-xl border bg-background/50 p-3">
          {words.map((w, i) => (
            <li key={i} className="rounded-lg bg-card px-2 py-1.5 text-sm">
              <span className="mr-1 text-muted-foreground">{i + 1}.</span>
              {w}
            </li>
          ))}
        </ol>
        <button
          onClick={() => {
            copySecret(mnemonic);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="mt-2 flex items-center gap-1.5 text-sm text-primary"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy to clipboard"}
        </button>
        <label className="mt-5 flex items-start gap-2 text-sm">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 h-4 w-4 accent-sky-400" />
          I've saved my recovery phrase somewhere safe.
        </label>
        {error && <p className="mt-3 text-sm text-destructive-foreground">{error}</p>}
        <button disabled={!saved || busy} onClick={() => run(() => wallet.createWallet(password, mnemonic))} className={`${primaryBtn} mt-5`}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Create wallet
        </button>
      </div>
    );
  }

  if (step === "import-secret") {
    return (
      <div className="mx-auto max-w-sm">
        {back("welcome")}
        <h2 className="mb-1 text-2xl font-bold">Import a wallet</h2>
        <p className="mb-4 text-sm text-muted-foreground">Use a recovery phrase or a Sui private key from any wallet.</p>
        <div className="mb-3 grid grid-cols-2 rounded-xl bg-card p-1 text-sm">
          {(["phrase", "key"] as const).map((m) => (
            <button
              key={m}
              onClick={() => {
                setImportMode(m);
                setSecret("");
              }}
              className={`rounded-lg py-2 ${importMode === m ? "bg-accent font-semibold" : "text-muted-foreground"}`}
            >
              {m === "phrase" ? "Recovery phrase" : "Private key"}
            </button>
          ))}
        </div>
        <textarea
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          rows={importMode === "phrase" ? 4 : 3}
          placeholder={importMode === "phrase" ? "Enter your 12 or 24 words, separated by spaces" : "suiprivkey1…"}
          className="w-full resize-none rounded-xl border bg-background/50 p-3 font-mono text-sm outline-none focus:border-primary"
          autoComplete="off"
          spellCheck={false}
        />
        {secret && !secretOk && <p className="mt-1 text-xs text-destructive-foreground">{importMode === "phrase" ? "Not a valid recovery phrase" : "Not a valid Sui private key"}</p>}
        <button disabled={!secretOk} onClick={() => setStep("import-password")} className={`${primaryBtn} mt-5`}>
          <KeyRound className="h-4 w-4" /> Continue
        </button>
      </div>
    );
  }

  // import-password
  return (
    <div className="mx-auto max-w-sm">
      {back("import-secret")}
      <h2 className="mb-1 text-2xl font-bold">Create a password</h2>
      <p className="mb-5 text-sm text-muted-foreground">You'll use it to unlock Suish on this device.</p>
      <PasswordFields password={password} confirm={confirm} setPassword={setPassword} setConfirm={setConfirm} />
      {error && <p className="mt-3 text-sm text-destructive-foreground">{error}</p>}
      <button
        disabled={!passwordOk || busy}
        onClick={() => run(() => wallet.importWallet(password, importMode === "phrase" ? { mnemonic: secret } : { privateKey: secret }))}
        className={`${primaryBtn} mt-6`}
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} Import wallet
      </button>
    </div>
  );
}
