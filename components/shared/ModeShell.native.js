import Meteor from '@meteorrn/core';
import { router } from 'expo-router';

import ModeShell from './ModeShell.js';
import { clearMCPConfiguration } from '../../services/mcp/mcpClient.js';
import { logoutToCosmos } from '../../services/session/cosmicLogout';

const ModeShellNative = (props) => {
  return (
    <ModeShell
      {...props}
      onLogout={() => {
        clearMCPConfiguration().finally(() => {
          logoutToCosmos(Meteor, () => router.replace('/(auth)'));
        });
      }}
    />
  );
};

export default ModeShellNative;