'use client';

import { useState } from 'react';
import { X, Check, Copy, Terminal, Rocket, Key as KeyIcon } from 'lucide-react';

interface OnboardingWizardProps {
  onComplete: () => void;
  onDismiss: () => void;
}

type Step = 'create-key' | 'install-sdk' | 'verify';

export function OnboardingWizard({ onComplete, onDismiss }: OnboardingWizardProps) {
  const [currentStep, setCurrentStep] = useState<Step>('create-key');
  const [apiKey, setApiKey] = useState<string>('');
  const [selectedLanguage, setSelectedLanguage] = useState<'node' | 'python' | 'go'>('node');

  const steps = [
    { id: 'create-key', label: 'Create API Key', icon: KeyIcon },
    { id: 'install-sdk', label: 'Install SDK', icon: Terminal },
    { id: 'verify', label: 'Verify Setup', icon: Rocket },
  ];

  const currentStepIndex = steps.findIndex((s) => s.id === currentStep);

  const handleApiKeyCreated = (key: string) => {
    setApiKey(key);
    setCurrentStep('install-sdk');
  };

  const handleNext = () => {
    if (currentStep === 'create-key') {
      setCurrentStep('install-sdk');
    } else if (currentStep === 'install-sdk') {
      setCurrentStep('verify');
    } else {
      onComplete();
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="p-6 border-b border-white/10 flex items-center justify-between sticky top-0 bg-card/95 backdrop-blur-md">
          <div>
            <h2 className="text-2xl font-bold">Get Started with FlowGuard</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Follow these steps to integrate FlowGuard into your application
            </p>
          </div>
          <button
            onClick={onDismiss}
            className="p-2 hover:bg-white/10 rounded-lg transition-colors"
            aria-label="Close onboarding wizard"
          >
            <X size={20} />
          </button>
        </div>

        {/* Progress Steps */}
        <div className="p-6 border-b border-white/10">
          <div className="flex items-center justify-between">
            {steps.map((step, index) => (
              <div key={step.id} className="flex items-center flex-1">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                      index <= currentStepIndex
                        ? 'bg-white text-black'
                        : 'bg-white/10 text-muted-foreground'
                    }`}
                  >
                    {index < currentStepIndex ? (
                      <Check size={20} />
                    ) : (
                      <step.icon size={20} />
                    )}
                  </div>
                  <span
                    className={`text-sm font-medium hidden md:block ${
                      index <= currentStepIndex ? 'text-white' : 'text-muted-foreground'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
                {index < steps.length - 1 && (
                  <div
                    className={`flex-1 h-0.5 mx-4 transition-colors ${
                      index < currentStepIndex ? 'bg-white' : 'bg-white/10'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Step Content */}
        <div className="p-6">
          {currentStep === 'create-key' && (
            <CreateKeyStep onKeyCreated={handleApiKeyCreated} />
          )}
          {currentStep === 'install-sdk' && (
            <InstallSdkStep
              apiKey={apiKey}
              selectedLanguage={selectedLanguage}
              onLanguageChange={setSelectedLanguage}
              onNext={handleNext}
            />
          )}
          {currentStep === 'verify' && (
            <VerifyStep onComplete={onComplete} />
          )}
        </div>
      </div>
    </div>
  );
}

function CreateKeyStep({
  onKeyCreated,
}: {
  onKeyCreated: (key: string) => void;
}) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-bold mb-2">Step 1: Create Your API Key</h3>
        <p className="text-muted-foreground">
          You&apos;ll need an API key to authenticate your application with FlowGuard.
        </p>
      </div>

      <div className="glass p-6 rounded-xl">
        <p className="text-sm mb-4">
          Click the button below to navigate to the API Keys page where you can create your first key.
        </p>
        <a
          href="/settings/api-keys"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 bg-white text-black px-4 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors"
        >
          <KeyIcon size={16} />
          Create API Key
        </a>
      </div>

      <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4">
        <p className="text-sm text-blue-400">
          <strong>Tip:</strong> After creating your key, copy it and return to this wizard. You&apos;ll need it for the next step.
        </p>
      </div>

      <div className="space-y-3">
        <label htmlFor="flowguard-api-key" className="block text-sm font-medium">
          Paste the API key you created
        </label>
        <input
          id="flowguard-api-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={apiKeyInput}
          onChange={(event) => setApiKeyInput(event.target.value)}
          placeholder="fg_live_..."
          className="w-full bg-black/30 border border-white/10 rounded-lg px-4 py-3 font-mono text-sm"
        />
        <div className="flex justify-end">
          <button
            type="button"
            disabled={!apiKeyInput.trim()}
            onClick={() => onKeyCreated(apiKeyInput.trim())}
            className="bg-white text-black px-6 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Save Key & Continue →
          </button>
        </div>
      </div>
    </div>
  );
}

function InstallSdkStep({
  apiKey,
  selectedLanguage,
  onLanguageChange,
  onNext,
}: {
  apiKey: string;
  selectedLanguage: 'node' | 'python' | 'go';
  onLanguageChange: (lang: 'node' | 'python' | 'go') => void;
  onNext: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const installCommands = {
    node: 'npm install flowguard-sdk',
    python: 'pip install flowguard-sdk',
    go: 'go get github.com/flowguard/flowguard-go',
  };

  const codeExamples = {
    node: `import { flowguard } from 'flowguard-sdk';

// Express
app.use(flowguard({
  apiKey: '${apiKey || 'fg_live_your_key_here'}',
  service: 'my-api',
  env: 'production'
}));

// Fastify
fastify.register(fastifyFlowGuard, {
  apiKey: '${apiKey || 'fg_live_your_key_here'}',
  service: 'my-api',
  env: 'production'
});`,
    python: `from flowguard import FlowGuardMiddleware

# Flask
app.wsgi_app = FlowGuardMiddleware(
    app.wsgi_app,
    api_key="${apiKey || 'fg_live_your_key_here'}",
    service="my-api",
    env="production"
)

# FastAPI
from flowguard.fastapi import FlowGuardMiddleware
app.add_middleware(
    FlowGuardMiddleware,
    api_key="${apiKey || 'fg_live_your_key_here'}",
    service="my-api",
    env="production"
)`,
    go: `import "github.com/flowguard/flowguard-go"

middleware := flowguard.New(flowguard.Config{
    APIKey:  "${apiKey || 'fg_live_your_key_here'}",
    Service: "my-api",
    Env:     "production",
})

// Use with your router
router.Use(middleware.Handler())`,
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-bold mb-2">Step 2: Install the SDK</h3>
        <p className="text-muted-foreground">
          Choose your language and follow the installation instructions.
        </p>
      </div>

      {/* Language Selector */}
      <div className="flex gap-2">
        {(['node', 'python', 'go'] as const).map((lang) => (
          <button
            key={lang}
            onClick={() => onLanguageChange(lang)}
            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
              selectedLanguage === lang
                ? 'bg-white text-black'
                : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            {lang === 'node' ? 'Node.js' : lang === 'python' ? 'Python' : 'Go'}
          </button>
        ))}
      </div>

      {/* Install Command */}
      <div>
        <label className="block text-sm font-medium mb-2">1. Install the package</label>
        <CodeBlock
          code={installCommands[selectedLanguage]}
          onCopy={() => handleCopy(installCommands[selectedLanguage])}
          copied={copied}
        />
      </div>

      {/* Code Example */}
      <div>
        <label className="block text-sm font-medium mb-2">2. Add to your application</label>
        <CodeBlock
          code={codeExamples[selectedLanguage]}
          onCopy={() => handleCopy(codeExamples[selectedLanguage])}
          copied={copied}
        />
      </div>

      <div className="flex justify-end">
        <button
          onClick={onNext}
          className="bg-white text-black px-6 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors"
        >
          Continue →
        </button>
      </div>
    </div>
  );
}

function VerifyStep({
  onComplete,
}: {
  onComplete: () => void;
}) {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-bold mb-2">Step 3: Verify Your Setup</h3>
        <p className="text-muted-foreground">
          Start your application and make a few API requests to verify FlowGuard is working.
        </p>
      </div>

      <div className="glass p-6 rounded-xl space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-6 h-6 bg-green-500/10 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
            <Check size={14} className="text-green-400" />
          </div>
          <div>
            <h4 className="font-medium mb-1">Start your application</h4>
            <p className="text-sm text-muted-foreground">
              Run your application with the FlowGuard middleware installed.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <div className="w-6 h-6 bg-green-500/10 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
            <Check size={14} className="text-green-400" />
          </div>
          <div>
            <h4 className="font-medium mb-1">Make API requests</h4>
            <p className="text-sm text-muted-foreground">
              Send a few requests to your API endpoints. FlowGuard will automatically capture the traffic.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <div className="w-6 h-6 bg-green-500/10 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
            <Check size={14} className="text-green-400" />
          </div>
          <div>
            <h4 className="font-medium mb-1">Check the dashboard</h4>
            <p className="text-sm text-muted-foreground">
              Return to the FlowGuard dashboard to see your service appear with captured endpoints.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4">
        <p className="text-sm text-blue-400">
          <strong>What&apos;s next?</strong> FlowGuard will monitor your API traffic, detect schema changes, and alert you before breaking changes reach production.
        </p>
      </div>

      <div className="flex justify-end gap-3">
        <a
          href="/services"
          className="px-6 py-2 bg-white/10 rounded-lg font-medium hover:bg-white/20 transition-colors"
        >
          View Services
        </a>
        <button
          onClick={onComplete}
          className="bg-white text-black px-6 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors"
        >
          Complete Setup ✓
        </button>
      </div>
    </div>
  );
}

function CodeBlock({
  code,
  onCopy,
  copied,
}: {
  code: string;
  onCopy: () => void;
  copied: boolean;
}) {
  return (
    <div className="relative">
      <pre aria-label="Code example" className="bg-black/30 rounded-lg p-4 overflow-x-auto text-sm font-mono">
        <code>{code}</code>
      </pre>
      <button
        onClick={onCopy}
        className="absolute top-2 right-2 p-2 bg-white/10 hover:bg-white/20 rounded transition-colors"
        aria-label="Copy code"
        title="Copy code"
      >
        {copied ? <Check size={16} className="text-green-400" /> : <Copy size={16} />}
      </button>
    </div>
  );
}
