import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Grid from '@mui/material/Grid';
import Typography from '@mui/material/Typography';
import { alpha, useTheme } from '@mui/material/styles';

import { fCurrency } from 'src/utils/format-number';

import { useTranslation } from 'src/contexts';

import { Iconify } from 'src/components/iconify';

// ======================================================================

type CardItem = {
  title: string;
  value: string;
  subtitle: string;
  note?: string;
  icon: string;
  color: 'primary' | 'error' | 'success' | 'warning' | 'info';
};

type Props = {
  revenue: number;
  cogs: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
  outstandingBalance: number;
};

export function ReportsSummaryCards({
  revenue,
  cogs,
  grossProfit,
  operatingExpenses,
  netProfit,
  outstandingBalance,
}: Props) {
  const theme = useTheme();
  const { t } = useTranslation();

  const grossMargin = revenue > 0 ? ((grossProfit / revenue) * 100).toFixed(1) : '0.0';
  const netMargin = revenue > 0 ? ((netProfit / revenue) * 100).toFixed(1) : '0.0';

  const cards: CardItem[] = [
    {
      title: t('reports.totalRevenue'),
      value: fCurrency(revenue),
      subtitle: t('reports.fromAllInvoices'),
      icon: 'solar:wallet-money-bold-duotone',
      color: 'primary',
    },
    {
      title: t('reports.cogs'),
      value: fCurrency(cogs),
      subtitle: t('reports.cogsSubtitle'),
      icon: 'solar:box-bold-duotone',
      color: 'info',
    },
    {
      title: t('reports.grossProfit'),
      value: fCurrency(grossProfit),
      subtitle: `${grossMargin}% ${t('reports.margin')}`,
      note: t('reports.grossProfitNote'),
      icon: 'solar:graph-new-up-bold-duotone',
      color: grossProfit >= 0 ? 'success' : 'error',
    },
    {
      title: t('reports.operatingExpenses'),
      value: fCurrency(operatingExpenses),
      subtitle: t('reports.operatingExpensesSubtitle'),
      icon: 'solar:card-send-bold-duotone',
      color: 'warning',
    },
    {
      title: t('reports.netProfit'),
      value: fCurrency(netProfit),
      subtitle: `${netMargin}% ${t('reports.margin')}`,
      note: t('reports.netProfitNote'),
      icon: 'solar:chart-bold-duotone',
      color: netProfit >= 0 ? 'success' : 'error',
    },
    {
      title: t('reports.outstandingBalance'),
      value: fCurrency(outstandingBalance),
      subtitle: t('reports.receivablesPayables'),
      icon: 'solar:clock-circle-bold-duotone',
      color: 'warning',
    },
  ];

  return (
    <Grid container spacing={3}>
      {cards.map((card) => (
        <Grid key={card.title} size={{ xs: 12, sm: 6, md: 4 }}>
          <Card
            sx={{
              p: 3,
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              height: '100%',
              boxShadow: theme.vars.customShadows.z8,
              border: `1px solid ${theme.vars.palette.divider}`,
              borderRadius: 2,
            }}
          >
            <Box
              sx={{
                width: 56,
                height: 56,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 1.5,
                backgroundColor: alpha(theme.palette[card.color].main, 0.16),
                color: `${card.color}.main`,
                flexShrink: 0,
              }}
            >
              <Iconify icon={card.icon} width={28} />
            </Box>

            <Box sx={{ minWidth: 0 }}>
              <Typography variant="subtitle2" sx={{ color: 'text.secondary' }}>
                {card.title}
              </Typography>
              <Typography variant="h5" noWrap>
                {card.value}
              </Typography>
              <Typography variant="caption" sx={{ color: 'text.disabled', display: 'block' }}>
                {card.subtitle}
              </Typography>
              {card.note && (
                <Typography
                  variant="caption"
                  sx={{ color: 'text.secondary', display: 'block', mt: 0.25, fontSize: '0.7rem' }}
                >
                  {card.note}
                </Typography>
              )}
            </Box>
          </Card>
        </Grid>
      ))}
    </Grid>
  );
}
