import CosmosScreen from '../../components/cosmos/CosmosScreen.native';
import Loguin from '../../components/loguin/Loguin.native';

// El despegue del login termina en el mismo cielo de estrellas que el menú principal.
export default function LoguinScreen() {
  return (
    <CosmosScreen>
      <Loguin />
    </CosmosScreen>
  );
}
