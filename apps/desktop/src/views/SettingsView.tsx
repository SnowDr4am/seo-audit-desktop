import { useEffect, useState } from 'react';
import { Button } from '../components/Button.js';
import { StatusBadge } from '../components/StatusBadge.js';
import { workerApi, type AppSettings, type SettingsInfo } from '../lib/worker.js';

type FieldKey = keyof AppSettings;

type FieldSpec = {
  key: FieldKey;
  label: string;
  placeholder: string;
  required: boolean;
  hint: React.ReactNode;
};

const FIELDS: FieldSpec[] = [
  {
    key: 'openrouterApiKey',
    label: 'OPENROUTER_API_KEY',
    placeholder: 'ключ OpenRouter',
    required: true,
    hint: (
      <>
        Ключ провайдера LLM для смыслового анализа аудита. Взять на{' '}
        <span className="mono">openrouter.ai/settings/keys</span>. Без него разделы аудита с
        ИИ-анализом будут помечены как недоступные.
      </>
    ),
  },
  {
    key: 'yandexApiKey',
    label: 'YANDEX_SEARCH_API_KEY',
    placeholder: 'API-ключ сервисного аккаунта Yandex Cloud',
    required: true,
    hint: (
      <>
        Ключ Yandex Search API для съёма выдачи и Вордстата. Создаётся в Yandex Cloud → сервисный
        аккаунт → API-ключ. Без него раздел «Поисковый спрос» будет недоступен, технический аудит
        выполнится полностью.
      </>
    ),
  },
  {
    key: 'yandexFolderId',
    label: 'YANDEX_FOLDER_ID',
    placeholder: 'например b1g…',
    required: false,
    hint: (
      <>
        Идентификатор каталога Yandex Cloud. Необязателен: если пусто, каталог определяется по
        сервисному ключу. Виден в консоли Yandex Cloud рядом с названием каталога.
      </>
    ),
  },
  {
    key: 'cruxApiKey',
    label: 'CRUX_API_KEY',
    placeholder: 'ключ Chrome UX Report (необязательно)',
    required: false,
    hint: (
      <>
        Ключ Google Chrome UX Report для полевых данных скорости. Необязателен: без него скорость
        меряется только лабораторно. Взять в Google Cloud Console (включить CrUX API).
      </>
    ),
  },
];

const EMPTY: AppSettings = {
  openrouterApiKey: null,
  yandexApiKey: null,
  yandexFolderId: null,
  cruxApiKey: null,
};

const toForm = (settings: AppSettings): Record<FieldKey, string> => ({
  openrouterApiKey: settings.openrouterApiKey ?? '',
  yandexApiKey: settings.yandexApiKey ?? '',
  yandexFolderId: settings.yandexFolderId ?? '',
  cruxApiKey: settings.cruxApiKey ?? '',
});

export function SettingsView({ onSaved }: { onSaved?: () => void }): React.JSX.Element {
  const [form, setForm] = useState<Record<FieldKey, string>>(toForm(EMPTY));
  const [effective, setEffective] = useState<SettingsInfo['effective'] | null>(null);
  const [reveal, setReveal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null);

  useEffect(() => {
    let alive = true;
    workerApi
      .getSettings()
      .then((info) => {
        if (!alive) return;
        setForm(toForm(info.settings));
        setEffective(info.effective);
      })
      .catch(() => {
        if (alive) setStatus({ kind: 'error', message: 'Не удалось загрузить настройки.' });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const update = (key: FieldKey, value: string): void => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setStatus(null);
  };

  const save = (): void => {
    setSaving(true);
    setStatus(null);
    const payload: AppSettings = {
      openrouterApiKey: form.openrouterApiKey.trim() === '' ? null : form.openrouterApiKey.trim(),
      yandexApiKey: form.yandexApiKey.trim() === '' ? null : form.yandexApiKey.trim(),
      yandexFolderId: form.yandexFolderId.trim() === '' ? null : form.yandexFolderId.trim(),
      cruxApiKey: form.cruxApiKey.trim() === '' ? null : form.cruxApiKey.trim(),
    };
    workerApi
      .saveSettings(payload)
      .then((info) => {
        setForm(toForm(info.settings));
        setEffective(info.effective);
        setStatus({ kind: 'ok', message: 'Сохранено. Ключи применятся со следующего аудита.' });
        onSaved?.();
      })
      .catch(() => setStatus({ kind: 'error', message: 'Не удалось сохранить настройки.' }))
      .finally(() => setSaving(false));
  };

  return (
    <section className="settings">
      <div className="section-header">
        <h2 className="section-header__title">Ключи и параметры</h2>
        <p className="section-header__lead">
          Ключи хранятся в зашифрованном виде в локальной базе приложения и никуда не отправляются,
          кроме самих провайдеров. Это заменяет файл <span className="mono">.env</span>.
        </p>
      </div>

      {effective !== null ? (
        <div className="settings__status">
          <StatusBadge tone={effective.search ? 'ok' : 'neutral'}>
            Поисковый спрос: {effective.search ? 'настроен' : 'нет ключа'}
          </StatusBadge>
          <StatusBadge tone={effective.analyst ? 'ok' : 'neutral'}>
            ИИ-анализ: {effective.analyst ? 'настроен' : 'нет ключа'}
          </StatusBadge>
        </div>
      ) : null}

      <div className="settings__form">
        {FIELDS.map((field) => (
          <label className="field" key={field.key}>
            <span className="field__name">
              {field.label}
              {field.required ? null : <span className="field__optional"> · необязательно</span>}
            </span>
            <input
              className="input"
              type={reveal ? 'text' : 'password'}
              value={form[field.key]}
              placeholder={field.placeholder}
              spellCheck={false}
              autoComplete="off"
              disabled={loading}
              onChange={(event) => update(field.key, event.target.value)}
            />
            <span className="field__hint">{field.hint}</span>
          </label>
        ))}
      </div>

      <div className="settings__actions">
        <label className="settings__reveal">
          <input
            type="checkbox"
            checked={reveal}
            onChange={(event) => setReveal(event.target.checked)}
          />
          Показать ключи
        </label>
        <span className="settings__spacer" />
        {status !== null ? (
          <span className={`settings__msg settings__msg--${status.kind}`}>{status.message}</span>
        ) : null}
        <Button icon="check" loading={saving} disabled={loading} onClick={save}>
          Сохранить
        </Button>
      </div>
    </section>
  );
}
