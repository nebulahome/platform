/**
 * The aliases on sample data in a whole window (`pnpm preview:alias`, development only): what the
 * gallery frames, at the size the app shows it. Without a house nothing answers a save or a test.
 */
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';

import { Toaster } from '@nebulahome/ui';

import { applyLanguage } from '@/i18n/language';
import { signIn } from '@/testing/alias-samples';

import { AliasPages } from './gallery-aliases';

import './styles/globals.css';

signIn([
  'alias:read',
  'alias:write',
  'automation:read',
  'automation:write',
  'scene:read',
  'entity:read',
  'entity:control',
  'history:read',
]);

/**
 * The page, in the language the address asks for.
 *
 * @returns The page.
 */
function AliasLab() {
  const language = window.location.search.includes('lang=it') ? 'it' : 'en';

  useEffect(() => {
    void applyLanguage(language);
  }, [language]);

  return (
    <div className="flex h-dvh overflow-hidden bg-canvas">
      <AliasPages at={window.location.hash.slice(1) || '/aliases'} />
      <Toaster />
    </div>
  );
}

const root = document.getElementById('root');

if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <AliasLab />
    </StrictMode>,
  );
}
