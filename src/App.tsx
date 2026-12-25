import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import { Forbidden } from './components/ui';
import { usePermissions, useSessionReady } from './data/store';
import type { Permission } from './data/types';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Customers from './pages/Customers';
import CustomerDetail from './pages/CustomerDetail';
import CustomerForm from './pages/CustomerForm';
import Leads from './pages/Leads';
import LeadDetail from './pages/LeadDetail';
import LeadForm from './pages/LeadForm';
import Payments from './pages/Payments';
import Packages from './pages/Packages';
import Tasks from './pages/Tasks';
import Reports from './pages/Reports';
import UsersPage from './pages/Users';
import SettingsPage from './pages/Settings';
import Messages from './pages/Messages';
import BulkImport from './pages/BulkImport';
import Certificates from './pages/Certificates';
import CertificateFirms from './pages/CertificateFirms';
import Finance, { AccountDetail } from './pages/Finance';
import { Invoices, Receipts } from './pages/FinanceLists';
import Contacts, { ContactDetail } from './pages/Contacts';
import CalendarPage from './pages/Calendar';
import Notes from './pages/Notes';
import Documents, { DocumentEditor, DocumentView } from './pages/Documents';
import Cards from './pages/Cards';
import Jobs, { JobDetail, JobForm } from './pages/Jobs';
import RoutePlanner from './pages/RoutePlanner';

function Guard({ perm, children }: { perm: Permission; children: ReactNode }) {
  const { can } = usePermissions();
  return can(perm) ? <>{children}</> : <Forbidden />;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = usePermissions();
  const ready = useSessionReady();
  const loc = useLocation();
  if (!ready) return null;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Guard perm="dashboard.view"><Dashboard /></Guard>} />
        <Route path="customers" element={<Guard perm="customers.view"><Customers /></Guard>} />
        <Route path="customers/new" element={<Guard perm="customers.create"><CustomerForm /></Guard>} />
        <Route path="customers/bulk" element={<Guard perm="customers.create"><BulkImport key="cb" entity="customers" mode="bulk" /></Guard>} />
        <Route path="customers/import" element={<Guard perm="customers.create"><BulkImport key="ci" entity="customers" mode="import" /></Guard>} />
        <Route path="customers/:id" element={<Guard perm="customers.view"><CustomerDetail /></Guard>} />
        <Route path="customers/:id/edit" element={<Guard perm="customers.edit"><CustomerForm /></Guard>} />
        <Route path="leads" element={<Guard perm="leads.view"><Leads /></Guard>} />
        <Route path="leads/new" element={<Guard perm="leads.create"><LeadForm /></Guard>} />
        <Route path="leads/bulk" element={<Guard perm="leads.create"><BulkImport key="lb" entity="leads" mode="bulk" /></Guard>} />
        <Route path="leads/import" element={<Guard perm="leads.create"><BulkImport key="li" entity="leads" mode="import" /></Guard>} />
        <Route path="leads/:id" element={<Guard perm="leads.view"><LeadDetail /></Guard>} />
        <Route path="leads/:id/edit" element={<Guard perm="leads.edit"><LeadForm /></Guard>} />
        <Route path="finance" element={<Guard perm="balance.view"><Finance /></Guard>} />
        <Route path="finance/accounts/:key" element={<Guard perm="balance.view"><AccountDetail /></Guard>} />
        <Route path="finance/invoices" element={<Guard perm="invoices.view"><Invoices /></Guard>} />
        <Route path="finance/invoices/import" element={<Guard perm="invoices.edit"><BulkImport key="ii" entity="invoices" mode="import" /></Guard>} />
        <Route path="finance/invoices/bulk" element={<Guard perm="invoices.edit"><BulkImport key="ib" entity="invoices" mode="bulk" /></Guard>} />
        <Route path="finance/receipts" element={<Guard perm="receipts.view"><Receipts /></Guard>} />
        <Route path="finance/receipts/import" element={<Guard perm="receipts.edit"><BulkImport key="ri" entity="receipts" mode="import" /></Guard>} />
        <Route path="finance/receipts/bulk" element={<Guard perm="receipts.edit"><BulkImport key="rb" entity="receipts" mode="bulk" /></Guard>} />
        <Route path="payments" element={<Guard perm="payments.view"><Payments /></Guard>} />
        <Route path="packages/bulk" element={<Guard perm="packages.manage"><BulkImport key="pb" entity="packages" mode="bulk" /></Guard>} />
        <Route path="packages/import" element={<Guard perm="packages.manage"><BulkImport key="pi" entity="packages" mode="import" /></Guard>} />
        <Route path="packages" element={<Guard perm="packages.view"><Packages /></Guard>} />
        <Route path="tasks" element={<Guard perm="tasks.view"><Tasks /></Guard>} />
        <Route path="contacts" element={<Guard perm="contacts.view"><Contacts /></Guard>} />
        <Route path="contacts/:id" element={<Guard perm="contacts.view"><ContactDetail /></Guard>} />
        <Route path="calendar" element={<Guard perm="calendar.view"><CalendarPage /></Guard>} />
        <Route path="notes" element={<Guard perm="notes.view"><Notes /></Guard>} />
        <Route path="documents" element={<Guard perm="documents.view"><Documents /></Guard>} />
        <Route path="documents/new" element={<Guard perm="documents.manage"><DocumentEditor key="new" /></Guard>} />
        <Route path="documents/:id" element={<Guard perm="documents.view"><DocumentView /></Guard>} />
        <Route path="documents/:id/edit" element={<Guard perm="documents.manage"><DocumentEditor key="edit" /></Guard>} />
        <Route path="cards" element={<Guard perm="cards.manage"><Cards /></Guard>} />
        <Route path="jobs" element={<Guard perm="jobs.view"><Jobs /></Guard>} />
        <Route path="jobs/new" element={<Guard perm="jobs.manage"><JobForm key="new" /></Guard>} />
        <Route path="jobs/:id" element={<Guard perm="jobs.view"><JobDetail /></Guard>} />
        <Route path="jobs/:id/edit" element={<Guard perm="jobs.manage"><JobForm key="edit" /></Guard>} />
        <Route path="route" element={<Guard perm="routes.view"><RoutePlanner /></Guard>} />
        <Route path="certificates/:code" element={<Guard perm="certificates.view"><CertificateFirms /></Guard>} />
        <Route path="certificates" element={<Guard perm="certificates.view"><Certificates /></Guard>} />
        <Route path="reports" element={<Guard perm="reports.view"><Reports /></Guard>} />
        <Route path="users" element={<Guard perm="users.manage"><UsersPage /></Guard>} />
        <Route path="messages" element={<Guard perm="messages.send"><Messages /></Guard>} />
        <Route path="settings" element={<Guard perm="settings.manage"><SettingsPage /></Guard>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
