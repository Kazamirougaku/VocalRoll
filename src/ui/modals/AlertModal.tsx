import { studioStore, useStudioState } from '../../state/studioStore';

export function AlertModal() {
  const { alertModal } = useStudioState();
  if (!alertModal.open) return null;

  const icon =
    alertModal.severity === 'error'
      ? '❌'
      : alertModal.severity === 'warning'
        ? '⚠️'
        : 'ℹ️';

  return (
    <div className="modal-backdrop" role="alertdialog" aria-modal="true" aria-label={alertModal.title}>
      <div className="modal-dialog">
        <div className="modal-header">
          <span className="modal-title">
            {icon} {alertModal.title}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => studioStore.closeAlert()}
          >
            ✕
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-message">{alertModal.message}</p>
          {alertModal.details && alertModal.details.length > 0 && (
            <ul className="modal-details-list">
              {alertModal.details.map((line, idx) => (
                <li key={idx}>• {line}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-accent"
            onClick={() => studioStore.closeAlert()}
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  );
}
