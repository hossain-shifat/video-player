import { useApi } from "../../../Context/apiContext";
import BrowsePage from "../../../Components/Media/BrowsePage";

export default function Movies() {
    const { movies, loading, errors } = useApi();
    return <BrowsePage label="Movie" plural="Movies" accent="primary" items={movies ?? []} loading={loading.media} error={errors.media} keyOf={(i) => i.id} />;
}
