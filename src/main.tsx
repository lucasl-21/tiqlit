import '@fontsource-variable/bricolage-grotesque';
import '@fontsource/dm-mono/400.css';
import '@fontsource/dm-mono/500.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BillPage } from './BillPage.tsx';
import { NewBill } from './NewBill.tsx';

const billId = /^\/t\/([\w-]+)\/?$/.exec(location.pathname)?.[1];

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <header className="brand"><a href="/">tiqlit</a></header>
    <main>{billId ? <BillPage id={billId} /> : <NewBill />}</main>
  </StrictMode>,
);
