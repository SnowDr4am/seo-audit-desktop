import { Button } from './Button.js';
import { Icon } from './Icon.js';
import type { useLlmModels } from '../lib/useLlmModels.js';
import type { LlmCheckResult } from '../lib/worker.js';

const labels: Record<LlmCheckResult['reason'], string> = {
  ok: 'Доступна',
  not_configured: 'Нет OPENROUTER_API_KEY',
  model_unavailable: 'Модель недоступна',
  auth_failed: 'Ключ отклонён',
  permission_denied: 'Нет доступа или средств',
  rate_limited: 'Лимит запросов',
  timeout: 'Истекло время ожидания',
  invalid_response: 'Некорректный ответ',
  unreachable: 'OpenRouter недоступен',
};

export function LlmCheckDialog({
  models,
  onCancel,
  onContinue,
}: {
  models: ReturnType<typeof useLlmModels>;
  onCancel: () => void;
  onContinue: (modelId: string | null) => void;
}): React.JSX.Element {
  const selected = models.health[models.selectedModel];
  const selectedAvailable = selected?.state === 'done' && selected.result.available;
  return (
    <div className="dialog-overlay" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-label="Проверка моделей">
        <div className="dialog__head">
          <span className="dialog__icon">
            <Icon name="activity" size={18} />
          </span>
          <span className="dialog__title">Проверка моделей OpenRouter</span>
        </div>
        <div className="dialog__body">
          <p className="note">
            Проверяем все модели одним коротким запросом. После проверки выберите доступную модель
            или запустите аудит без ИИ.
          </p>
          {models.catalogue === null && !models.error ? (
            <p className="note" aria-live="polite">
              Загружаем список моделей…
            </p>
          ) : null}
          {models.error ? (
            <p className="hero__error">Не удалось загрузить список моделей.</p>
          ) : null}
          <fieldset className="model-picker__options" aria-live="polite">
            <legend className="model-picker__legend">Модель для ИИ-анализа</legend>
            {models.catalogue?.models.map(({ modelId, model }) => {
              const health = models.health[modelId];
              const available = health?.state === 'done' && health.result.available;
              const state =
                health?.state === 'checking'
                  ? 'pending'
                  : health?.state === 'done' && health.result.available
                    ? 'ok'
                    : 'down';
              const label =
                health?.state === 'checking' || health === undefined
                  ? 'Проверяем…'
                  : health.state === 'done'
                    ? labels[health.result.reason]
                    : 'Не удалось проверить';
              return (
                <label
                  className="model-option"
                  key={modelId}
                  data-selected={models.selectedModel === modelId && available}
                  data-disabled={!available}
                >
                  <input
                    type="radio"
                    name="llm-model"
                    value={modelId}
                    checked={models.selectedModel === modelId && available}
                    disabled={!available}
                    onChange={() => models.setSelectedModel(modelId)}
                  />
                  <span className="model-option__body">
                    <span className="model-option__name">{model}</span>
                    <span className="model-option__status">
                      <span className={`status-dot status-dot--${state}`} />
                      {label}
                    </span>
                  </span>
                </label>
              );
            })}
          </fieldset>
        </div>
        <div className="dialog__actions">
          <Button variant="secondary" onClick={onCancel}>
            Отмена
          </Button>
          <Button
            variant="secondary"
            disabled={models.checking || (models.catalogue === null && !models.error)}
            onClick={() => onContinue(null)}
          >
            Без ИИ
          </Button>
          <Button
            disabled={models.checking || !selectedAvailable}
            onClick={() => onContinue(models.selectedModel)}
          >
            Начать аудит
          </Button>
        </div>
      </div>
    </div>
  );
}
