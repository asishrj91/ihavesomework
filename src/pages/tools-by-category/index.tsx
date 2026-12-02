import { useParams } from 'react-router-dom';
import ToolLibrary from '../../components/ToolLibrary';
export default function ToolsByCategory() {
  const { categoryName } = useParams();
  return <ToolLibrary category={categoryName} />;
}
