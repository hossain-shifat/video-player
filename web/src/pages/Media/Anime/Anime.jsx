import { useApi } from "../../../Context/apiContext";
import BrowsePage from "../../../Components/Media/BrowsePage";

// Same page as Series — fed by the anime list from apiContext.
export default function Anime() {
    const { anime, loading, errors } = useApi();
    return <BrowsePage label="Anime" plural="Anime" accent="secondary" items={anime ?? []} loading={loading.media} error={errors.media} keyOf={(i) => i.seriesKey ?? i.id ?? i.title} />;
}
