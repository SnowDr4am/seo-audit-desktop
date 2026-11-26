import { useRef, useState } from 'react';
import { Button } from '../components/Button.js';
import { HeroVisual } from '../components/HeroVisual.js';
import { Icon, type IconName } from '../components/Icon.js';
import { StatusBadge } from '../components/StatusBadge.js';
import type { SearchRegionOption, SearchSettingsInfo } from '../lib/worker.js';

export type StartViewProps = {
  onScan: (url: string, region: SearchRegionOption) => void;
  busy: boolean;
  search: SearchSettingsInfo | null;
  initialUrl: string;
};

const EXAMPLES = ['example.com', 'ya.ru', 'google.com'];

/**
 * A shape check only — the canonical rules (scheme, blocked hosts, DNS rebinding) live in
 * `@scanner/shared` and run in the worker. This exists so the field can react before a round
 * trip, not to decide what is scannable.
 */
const looksLikeUrl = (value: string): boolean => {
  const trimmed = value.trim();
  if (trimmed === '') return false;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.hostname.includes('.') &&
      !url.hostname.startsWith('.') &&
      !url.hostname.endsWith('.')
    );
  } catch {
    return false;
  }
};

type Feature = {
  title: string;
  icon: IconName;
  soon: boolean;
  items: string[];
};

const FEATURES: Feature[] = [
  {
    title: 'Базовые параметры',
    icon: 'activity',
    soon: false,
    items: ['Загрузка страницы', 'Title и H1', 'Объём текста', 'Редиректы и статус'],
  },
  {
    title: 'Структура и шаблоны',
    icon: 'layers',
    soon: false,
    items: [
      'Технические проверки',
      'Типы страниц и шаблоны',
      'Системные проблемы',
      'Скриншоты шаблонов',
    ],
  },
  {
    title: 'Поисковый спрос',
    icon: 'compass',
    soon: false,
    items: ['Тематики и семантика', 'Кластеры и частотность', 'Позиции в выдаче', 'Точки роста'],
  },
];

const DEFAULT_REGION: SearchRegionOption = {
  id: '225',
  label: 'Россия',
  kind: 'country',
  market: 'RU',
};

export function StartView({ onScan, busy, search, initialUrl }: StartViewProps): React.JSX.Element {
  const [value, setValue] = useState(initialUrl);
  const [touched, setTouched] = useState(false);
  const [regionId, setRegionId] = useState(DEFAULT_REGION.id);
  const input = useRef<HTMLInputElement>(null);

  const regions = search?.regions ?? [DEFAULT_REGION];
  const region = regions.find((item) => item.id === regionId) ?? regions[0] ?? DEFAULT_REGION;

  const valid = looksLikeUrl(value);
  const showError = touched && value.trim() !== '' && !valid;

  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    setTouched(true);
    if (busy) return;
    if (valid) onScan(value.trim(), region);
    else input.current?.focus();
  };

  const useExample = (example: string): void => {
    setValue(example);
    setTouched(false);
    input.current?.focus();
  };

  return (
    <>
      <section className="hero">
        <div>
          <p className="hero__eyebrow">SEO Audit</p>
          <h1 className="hero__title">Проверьте сайт</h1>
          <p className="hero__lead">Scanner проанализирует сайт и соберёт технический SEO-отчёт.</p>

          <form className="scanbar" onSubmit={submit} data-invalid={showError}>
            <span className="scanbar__icon">
              <Icon name="globe" size={18} />
            </span>
            <input
              ref={input}
              className="scanbar__input"
              value={value}
              placeholder="https://example.com"
              aria-label="Адрес сайта"
              aria-invalid={showError}
              spellCheck={false}
              autoComplete="off"
              autoFocus
              onChange={(event) => setValue(event.target.value)}
              onBlur={() => setTouched(true)}
            />
            <Button
              type="submit"
              size="lg"
              icon="search"
              loading={busy}
              disabled={value.trim() === ''}
            >
              Сканировать
            </Button>
          </form>

          <details className="search-settings">
            <summary>
              <Icon name="chevronRight" size={13} />
              Параметры поиска
              <span className="search-settings__summary">Яндекс · Россия · {region.label}</span>
            </summary>
            <div className="search-settings__body">
              <label className="field">
                <span className="field__name">Поисковая система</span>
                <select className="select" value="yandex" disabled>
                  <option value="yandex">Яндекс</option>
                </select>
              </label>
              <label className="field">
                <span className="field__name">Рынок и язык</span>
                <select className="select" value="RU" disabled>
                  <option value="RU">Россия · русский</option>
                </select>
              </label>
              <label className="field">
                <span className="field__name">Регион</span>
                <select
                  className="select"
                  value={region.id}
                  onChange={(event) => setRegionId(event.target.value)}
                >
                  {regions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {search !== null && !search.available ? (
              <p className="note">
                Ключ поискового провайдера не настроен — раздел «Поисковый спрос» будет помечен как
                недоступный. Технический аудит выполнится полностью.
              </p>
            ) : null}
          </details>

          <div className="hero__foot">
            {showError ? (
              <p className="hero__error">
                Похоже, это не адрес сайта. Пример: example.com или https://example.com/page
              </p>
            ) : (
              <>
                <p className="hero__note">Быстрый аудит: обход сайта, шаблоны и поисковый спрос.</p>
                <span className="chips">
                  <span className="chips__label">Например:</span>
                  {EXAMPLES.map((example) => (
                    <button
                      key={example}
                      type="button"
                      className="chip"
                      onClick={() => useExample(example)}
                    >
                      {example}
                    </button>
                  ))}
                </span>
              </>
            )}
          </div>
        </div>

        <HeroVisual />
      </section>

      <section>
        <div className="section-header">
          <h2 className="section-header__title">Что проверяется сейчас</h2>
        </div>
        <div className="features">
          {FEATURES.map((feature) => (
            <article
              key={feature.title}
              className={feature.soon ? 'feature feature--soon' : 'feature'}
            >
              <div className="feature__top">
                <span className="feature__icon">
                  <Icon name={feature.icon} size={16} />
                </span>
                <span className="feature__title">{feature.title}</span>
                {feature.soon ? <StatusBadge>Скоро</StatusBadge> : null}
              </div>
              <ul className="feature__list">
                {feature.items.map((item) => (
                  <li key={item}>
                    <span className="feature__tick">
                      <Icon name="check" size={13} />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
