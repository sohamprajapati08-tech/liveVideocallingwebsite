import { useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../api.js';

export default function CaptchaField({ onChange, resetKey = 0 }) {
  const [config, setConfig] = useState(null);
  const [challenge, setChallenge] = useState(null);
  const [answer, setAnswer] = useState('');
  const [turnstileNode, setTurnstileNode] = useState(null);
  const [captchaError, setCaptchaError] = useState('');
  const updateRef = useRef(onChange);
  updateRef.current = onChange;

  const loadBuiltinChallenge = async () => {
    setAnswer('');
    updateRef.current({});
    try {
      const data = await api('/captcha/challenge');
      setChallenge(data.challenge);
      setCaptchaError('');
    } catch (err) {
      setCaptchaError(err.message);
    }
  };

  useEffect(() => {
    let active = true;
    api('/captcha/config')
      .then(async (result) => {
        if (!active) return;
        setConfig(result);
        if (result.enabled && result.provider === 'builtin') {
          const data = await api('/captcha/challenge');
          if (active) setChallenge(data.challenge);
        }
      })
      .catch((err) => {
        if (active) setCaptchaError(err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (resetKey === 0) return;
    if (config?.enabled && config.provider === 'builtin') {
      loadBuiltinChallenge();
    } else if (config?.enabled && config.provider === 'turnstile' && turnstileNode?.dataset.widgetId) {
      window.turnstile?.reset(turnstileNode.dataset.widgetId);
      updateRef.current({ captchaToken: '' });
    }
  }, [resetKey]);

  useEffect(() => {
    if (!config?.enabled || config.provider !== 'turnstile' || !turnstileNode) return undefined;
    let script = document.querySelector('script[data-sp-turnstile]');
    let createdScript = false;

    const renderWidget = () => {
      if (!window.turnstile || !turnstileNode.isConnected) return;
      try {
        const widgetId = window.turnstile.render(turnstileNode, {
          sitekey: config.siteKey,
          theme: 'dark',
          callback: (token) => updateRef.current({ captchaToken: token }),
          'expired-callback': () => updateRef.current({ captchaToken: '' }),
          'error-callback': () => updateRef.current({ captchaToken: '' }),
        });
        turnstileNode.dataset.widgetId = widgetId;
      } catch (err) {
        setCaptchaError(`CAPTCHA could not be initialized: ${err.message}`);
      }
    };

    if (!script) {
      script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.spTurnstile = 'true';
      script.addEventListener('load', renderWidget);
      document.head.appendChild(script);
      createdScript = true;
    } else if (window.turnstile) {
      renderWidget();
    } else {
      script.addEventListener('load', renderWidget);
    }

    return () => {
      script?.removeEventListener('load', renderWidget);
      const id = turnstileNode.dataset.widgetId;
      if (id && window.turnstile) {
        window.turnstile.remove(id);
      }
      if (createdScript && script?.isConnected) {
        script.remove();
      }
    };
  }, [config, turnstileNode]);

  if (!config?.enabled) {
    return captchaError ? <div className="alert alert-error">{captchaError}</div> : null;
  }

  if (config.provider === 'turnstile') {
    return (
      <div className="captcha-box">
        <span className="field-hint">
          <ShieldCheck size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
          Complete the human verification challenge.
        </span>
        <div ref={setTurnstileNode} />
        {captchaError && <span className="field-hint">{captchaError}</span>}
      </div>
    );
  }

  return (
    <div className="captcha-box">
      <div className="captcha-row">
        <span className="captcha-question">{challenge?.question || 'Loading challenge…'}</span>
        <input
          className="input captcha-answer"
          inputMode="numeric"
          aria-label="Human verification answer"
          placeholder="Answer"
          required
          value={answer}
          onChange={(event) => {
            const next = event.target.value.replace(/\D/g, '').slice(0, 3);
            setAnswer(next);
            updateRef.current({ captchaToken: challenge?.token, captchaAnswer: next });
          }}
        />
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          aria-label="Refresh verification question"
          onClick={loadBuiltinChallenge}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <span className="field-hint">Human verification helps protect public rooms from abuse.</span>
      {captchaError && <span className="field-hint">{captchaError}</span>}
    </div>
  );
}
