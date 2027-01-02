import { Routes } from '@angular/router';
import type { QuoteWizardPage } from './features/quote-wizard/quote-wizard.page';
import type { OrderPage } from './features/orders/order.page';
import type { ProfitPage } from './features/profit/profit.page';

const leaveEditor = (page: {canLeave(): boolean}) => page.canLeave();
const leaveQuotation = (page: QuoteWizardPage) => page.canLeave();

export const routes: Routes = [
  { path: 'profitability', loadComponent: () => import('./features/profit/profit.page').then(m => m.ProfitPage) },
  { path:'orders/:id/buyer-po',canDeactivate:[leaveEditor],loadComponent:()=>import('./features/orders/buyer-po.page').then(m=>m.BuyerPOPage) },
  { path:'orders/:id/costing',canDeactivate:[(p:ProfitPage)=>p.canLeave()],loadComponent:()=>import('./features/profit/profit.page').then(m=>m.ProfitPage) },
  { path: 'orders/:id/shipments/:shipmentId', loadComponent: () => import('./features/quotation-print/quotation-print.page').then(m => m.QuotationPrintPage) },
  { path: 'orders', loadComponent: () => import('./features/orders/orders.page').then(m => m.OrdersPage) },
  { path: 'orders/:id', canDeactivate: [(page: OrderPage) => page.canLeave()], loadComponent: () => import('./features/orders/order.page').then(m => m.OrderPage) },
  { path: '', pathMatch: 'full', loadComponent: () => import('./features/dashboard/dashboard.page').then(m => m.DashboardPage) },
  { path: 'quotes', loadComponent: () => import('./features/quotation-list/quotation-list.page').then(m => m.QuotationListPage) },
  { path: 'quotes/new', canDeactivate: [leaveQuotation], loadComponent: () => import('./features/quote-wizard/quote-wizard.page').then(m => m.QuoteWizardPage) },
  { path: 'quotes/:id/edit', canDeactivate: [leaveQuotation], loadComponent: () => import('./features/quote-wizard/quote-wizard.page').then(m => m.QuoteWizardPage) },
  { path: 'quotes/:id/print', loadComponent: () => import('./features/quotation-print/quotation-print.page').then(m => m.QuotationPrintPage) },
  { path: 'master-data', canDeactivate: [leaveEditor], loadComponent: () => import('./features/master-data/master-data.page').then(m => m.MasterDataPage) },
  { path: 'settings', canDeactivate: [leaveEditor], loadComponent: () => import('./features/settings/settings.page').then(m => m.SettingsPage) },
  { path: '**', redirectTo: '' },
];
