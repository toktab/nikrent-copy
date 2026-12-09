import { Modal } from './Modal';

interface Props {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  /** a second way to go on, between cancel and confirm */
  altLabel?: string;
  onAlt?: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  altLabel,
  onAlt,
  onCancel,
}: Props) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button className="btn" onClick={onCancel}>
            გაუქმება
          </button>
          {altLabel && onAlt && (
            <button
              className="btn"
              onClick={() => {
                onAlt();
                onCancel();
              }}
            >
              {altLabel}
            </button>
          )}
          <button
            className={`btn primary${danger ? ' danger' : ''}`}
            onClick={() => {
              onConfirm();
              onCancel();
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="confirm-text">{message}</p>
    </Modal>
  );
}
