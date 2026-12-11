import type { Client } from 'src/_mock/_data';

import { useState, useEffect } from 'react';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { useGlobalScan, useTranslation } from 'src/contexts';

// ======================================================================

type Props = {
  open: boolean;
  client: Client | null;
  onClose: () => void;
  onSubmit: (data: { clientId: string; amount: number; date: string; note: string }) => Promise<void>;
};

const getTodayISO = () => new Date().toISOString().split('T')[0];

export function ClientsManualDebtDialog({ open, client, onClose, onSubmit }: Props) {
  const { t } = useTranslation();
  const { setFormOpen } = useGlobalScan();

  const [amountInput, setAmountInput] = useState('');
  const [date, setDate] = useState(getTodayISO);
  const [note, setNote] = useState('');
  const [amountError, setAmountError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFormOpen(open);
    if (open) {
      setAmountInput('');
      setDate(getTodayISO());
      setNote('');
      setAmountError('');
      setSaving(false);
    }
    return () => setFormOpen(false);
  }, [open, setFormOpen]);

  if (!client) return null;

  const handleSubmit = async () => {
    if (saving) return;

    const trimmed = amountInput.trim();
    if (!trimmed) {
      setAmountError(t('clients.amountRequired'));
      return;
    }

    const numericAmount = Number(trimmed);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setAmountError(t('clients.amountMustBePositive'));
      return;
    }

    try {
      setSaving(true);
      await onSubmit({
        clientId: client.id,
        amount: numericAmount,
        date: date || getTodayISO(),
        note: note.trim(),
      });
      onClose();
    } catch {
      // Error feedback handled by caller
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{t('clients.addManualDebt')}</DialogTitle>

      <DialogContent sx={{ pt: 3 }}>
        <Box sx={{ mb: 3 }}>
          <Typography variant="subtitle2" color="text.secondary">
            {t('sales.client')}
          </Typography>
          <Typography variant="h6">{client.name}</Typography>
        </Box>

        <TextField
          fullWidth
          required
          autoFocus
          label={t('clients.debtAmount')}
          type="number"
          value={amountInput}
          onChange={(e) => {
            setAmountInput(e.target.value);
            if (amountError) setAmountError('');
          }}
          error={!!amountError}
          helperText={amountError}
          slotProps={{ htmlInput: { min: 0, step: 'any' } }}
        />

        <TextField
          fullWidth
          label={t('clients.debtDate')}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ mt: 2 }}
        />

        <TextField
          fullWidth
          label={t('clients.debtNote')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          sx={{ mt: 2 }}
          multiline
          minRows={2}
        />
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button variant="outlined" color="inherit" onClick={onClose} disabled={saving}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" onClick={handleSubmit} disabled={saving}>
          {t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
