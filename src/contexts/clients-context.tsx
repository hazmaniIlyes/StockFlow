import type { ReactNode } from 'react';
import type { Client, ManualDebt } from 'src/_mock/_data';

import { useRef, useMemo, useState, useEffect, useContext, useCallback, createContext } from 'react';

import { clientsDB, isElectron, manualDebtsDB } from 'src/services/db'; // Import database service for SQLite client operations

// ======================================================================

type ClientsContextType = {
  clients: Client[];
  manualDebts: Record<string, ManualDebt[]>;
  getClient: (id: string) => Client | undefined;
  getClientByName: (name: string) => Client | undefined;
  addClient: (client: Omit<Client, 'id'>) => Client;
  updateClient: (id: string, data: Partial<Client>) => void;
  deleteClient: (id: string) => void;
  recordPayment: (id: string, amount: number) => void;
  getManualDebts: (clientId: string) => Promise<ManualDebt[]>;
  addManualDebt: (data: {
    clientId: string;
    amount: number;
    date?: string;
    note?: string;
  }) => Promise<ManualDebt>;
  updateClientFromInvoice: (
    clientName: string,
    phone: string,
    address: string,
    invoiceTotal: number,
    amountPaid: number,
    taxInfo?: { nif?: string; nis?: string; rc?: string; ai?: string }
  ) => void;
  clearAll: () => void;
};

const ClientsContext = createContext<ClientsContextType | null>(null);

export function useClients() {
  const context = useContext(ClientsContext);
  if (!context) {
    throw new Error('useClients must be used within a ClientsProvider');
  }
  return context;
}

type ProviderProps = {
  children: ReactNode;
};

export function ClientsProvider({ children }: ProviderProps) {
  const [clients, setClients] = useState<Client[]>([]);
  const [manualDebts, setManualDebts] = useState<Record<string, ManualDebt[]>>({});
  // Keep refs always pointing to the latest arrays so stable callbacks
  // (with [] deps) can access current data without causing recreations.
  const clientsRef = useRef<Client[]>(clients);
  useEffect(() => { clientsRef.current = clients; }, [clients]);
  const manualDebtsRef = useRef<Record<string, ManualDebt[]>>(manualDebts);
  useEffect(() => { manualDebtsRef.current = manualDebts; }, [manualDebts]);

  // ── Load clients from SQLite on mount ──────────────────────────────
  // Replaces the old useState([]) that used no initial data or mock data.
  useEffect(() => {
    if (isElectron()) {
      // Load all clients from the SQLite database when the context provider mounts
      clientsDB.getAll().then((dbClients) => {
        setClients(dbClients); // Populate React state with database data
      }).catch((err) => {
        window.appLog?.error('[ClientsContext] Failed to load clients from SQLite:', err);
      });
    }
  }, []); // Empty deps = run only once on mount

  const getClient = useCallback((id: string) => clients.find((c) => c.id === id), [clients]);

  const getClientByName = useCallback(
    (name: string) => clients.find((c) => c.name.toLowerCase() === name.toLowerCase()),
    [clients]
  );

  const addClient = useCallback((data: Omit<Client, 'id'>) => {
    const newClient: Client = { ...data, id: `client-${Date.now()}` }; // Generate unique ID

    // ── Persist new client to SQLite ──────────────────────────────────
    if (isElectron()) {
      clientsDB.add(newClient).catch((err) => {
        window.appLog?.error('[ClientsContext] Failed to add client to SQLite:', err);
      });
    }

    setClients((prev) => [newClient, ...prev]); // Add to front of list
    return newClient;
  }, []);

  const updateClient = useCallback((id: string, data: Partial<Client>) => {
    // ── Persist update to SQLite ─────────────────────────────────────
    if (isElectron()) {
      clientsDB.update(id, data).catch((err) => {
        window.appLog?.error('[ClientsContext] Failed to update client in SQLite:', err);
      });
    }

    setClients((prev) => prev.map((c) => (c.id === id ? { ...c, ...data } : c)));
  }, []);

  const deleteClient = useCallback((id: string) => {
    // ── Delete from SQLite ───────────────────────────────────────────
    if (isElectron()) {
      clientsDB.delete(id).catch((err) => {
        window.appLog?.error('[ClientsContext] Failed to delete client from SQLite:', err);
      });
    }

    setClients((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const recordPayment = useCallback((id: string, amount: number) => {
    // Read latest clients from ref — avoids stale closure, no need for [clients] dep
    const target = clientsRef.current.find((c) => c.id === id);
    if (!target) return;

    const newTotalPaid = target.totalPaid + amount;
    const newRemainingBalance = Math.max(0, target.remainingBalance - amount);
    const newStatus = newRemainingBalance <= 0 ? 'paid' : newTotalPaid > 0 ? 'partly-paid' : 'unpaid';

    // 2. Safely trigger SQLite exactly once
    if (isElectron()) {
      clientsDB.update(id, {
        totalPaid: newTotalPaid,
        remainingBalance: newRemainingBalance,
        status: newStatus,
      }).catch((err) => {
        window.appLog?.error('[ClientsContext] Failed to record payment in SQLite:', err);
      });
    }

    // 3. Queue the pure setState updater securely
    setClients((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              totalPaid: newTotalPaid,
              remainingBalance: newRemainingBalance,
              status: newStatus,
            }
          : c
      )
    );
  }, []); // clientsRef is stable — no dep needed

  // Update or create client when an invoice is created/updated
  const updateClientFromInvoice = useCallback(
    (
      clientName: string,
      phone: string,
      address: string,
      invoiceTotal: number,
      amountPaid: number,
      taxInfo?: { nif?: string; nis?: string; rc?: string; ai?: string }
    ) => {
      // 1. Evaluate synchronously using standard closure scope to prevent React Double-Render errors
      const existing = clients.find((c) => c.name.toLowerCase() === clientName.toLowerCase());

      if (existing) {
        // Build updated client map
        const updatedClient = {
          ...existing,
          phone: phone || existing.phone,
          address: address || existing.address,
          nif: taxInfo?.nif !== undefined ? taxInfo.nif : existing.nif,
          nis: taxInfo?.nis !== undefined ? taxInfo.nis : existing.nis,
          rc: taxInfo?.rc !== undefined ? taxInfo.rc : existing.rc,
          ai: taxInfo?.ai !== undefined ? taxInfo.ai : existing.ai,
          totalPurchases: existing.totalPurchases + invoiceTotal,
          totalPaid: existing.totalPaid + amountPaid,
          remainingBalance: existing.remainingBalance + (invoiceTotal - amountPaid),
          lastInvoiceDate: new Date().toISOString().split('T')[0],
          status: (() => { const rem = existing.remainingBalance + (invoiceTotal - amountPaid); const paid = existing.totalPaid + amountPaid; return rem <= 0 ? 'paid' : paid > 0 ? 'partly-paid' : 'unpaid'; })() as Client['status'],
        };

        // 2. Safely call SQLite side-effect EXACTLY ONCE block before setting state!
        if (isElectron()) {
          clientsDB.update(existing.id, {
            phone: updatedClient.phone,
            address: updatedClient.address,
            nif: updatedClient.nif,
            nis: updatedClient.nis,
            rc: updatedClient.rc,
            ai: updatedClient.ai,
            totalPurchases: updatedClient.totalPurchases,
            totalPaid: updatedClient.totalPaid,
            remainingBalance: updatedClient.remainingBalance,
            lastInvoiceDate: updatedClient.lastInvoiceDate,
            status: updatedClient.status,
          }).catch((err) => {
            window.appLog?.error('[ClientsContext] Failed to update client from invoice in SQLite:', err);
          });
        }

        // 3. Delegate pure logic directly to React
        setClients((prev) => prev.map((c) => (c.id === existing.id ? updatedClient : c)));
      } else {
        // Client doesn't exist, safely bootstrap a new profile
        const newClient: Client = {
          id: `client-${Date.now()}`,
          name: clientName,
          phone,
          address,
          nif: taxInfo?.nif,
          nis: taxInfo?.nis,
          rc: taxInfo?.rc,
          ai: taxInfo?.ai,
          totalPurchases: invoiceTotal,
          totalPaid: amountPaid,
          remainingBalance: invoiceTotal - amountPaid,
          lastInvoiceDate: new Date().toISOString().split('T')[0],
          status: (amountPaid <= 0 ? 'unpaid' : invoiceTotal - amountPaid > 0 ? 'partly-paid' : 'paid') as Client['status'],
        };

        // Execute side-effect EXACTLY ONCE block
        if (isElectron()) {
          clientsDB.add(newClient).catch((err) => {
            window.appLog?.error('[ClientsContext] Failed to add new client from invoice to SQLite:', err);
          });
        }

        // Delegate pure append logic explicitly backwards
        setClients((prev) => [newClient, ...prev]);
      }
    },
    [clients] // Vital dependency addition to capture existing matrix
  );

  const clearAll = useCallback(() => {
    // ── Clear all clients from SQLite ────────────────────────────────
    if (isElectron()) {
      clientsDB.clearAll().catch((err) => {
        window.appLog?.error('[ClientsContext] Failed to clear all clients from SQLite:', err);
      });
    }

    setClients([]);
    setManualDebts({});
  }, []);

  const getManualDebts = useCallback(async (clientId: string): Promise<ManualDebt[]> => {
    if (isElectron()) {
      try {
        const debts = await manualDebtsDB.getByClient(clientId);
        setManualDebts((prev) => ({ ...prev, [clientId]: debts }));
        return debts;
      } catch (err) {
        window.appLog?.error('[ClientsContext] Failed to load manual debts from SQLite:', err);
        return [];
      }
    }
    return manualDebtsRef.current[clientId] ?? [];
  }, []);

  const addManualDebt = useCallback(
    async (data: {
      clientId: string;
      amount: number;
      date?: string;
      note?: string;
    }): Promise<ManualDebt> => {
      const amount = Number(data.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('Manual debt amount must be greater than 0');
      }
      const target = clientsRef.current.find((c) => c.id === data.clientId);
      if (!target) {
        throw new Error('Client not found');
      }

      const newDebt: ManualDebt = {
        id: `debt-${Date.now()}`,
        clientId: data.clientId,
        amount,
        date: data.date || new Date().toISOString().split('T')[0],
        note: data.note?.trim() || '',
        createdAt: new Date().toISOString(),
      };

      const savedDebt = isElectron() ? await manualDebtsDB.add(newDebt) : newDebt;

      setManualDebts((prev) => ({
        ...prev,
        [data.clientId]: [savedDebt, ...(prev[data.clientId] ?? [])],
      }));

      setClients((prev) =>
        prev.map((c) => {
          if (c.id !== data.clientId) return c;
          const newTotalPurchases = c.totalPurchases + savedDebt.amount;
          const newRemainingBalance = c.remainingBalance + savedDebt.amount;
          const newStatus: Client['status'] =
            newRemainingBalance <= 0 ? 'paid' : c.totalPaid > 0 ? 'partly-paid' : 'unpaid';
          return {
            ...c,
            totalPurchases: newTotalPurchases,
            remainingBalance: newRemainingBalance,
            status: newStatus,
          };
        })
      );

      return savedDebt;
    },
    []
  );

  const value = useMemo(
    () => ({
      clients,
      manualDebts,
      getClient,
      getClientByName,
      addClient,
      updateClient,
      deleteClient,
      recordPayment,
      getManualDebts,
      addManualDebt,
      updateClientFromInvoice,
      clearAll,
    }),
    [
      clients,
      manualDebts,
      getClient,
      getClientByName,
      addClient,
      updateClient,
      deleteClient,
      recordPayment,
      getManualDebts,
      addManualDebt,
      updateClientFromInvoice,
      clearAll,
    ]
  );

  return <ClientsContext.Provider value={value}>{children}</ClientsContext.Provider>;
}
