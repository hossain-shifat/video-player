import { useApi } from "../../../Context/apiContext";
import BrowsePage from "../../../Components/Media/BrowsePage";

export default function Series() {
    const { series, loading, errors } = useApi();
    return <BrowsePage label="Series" plural="Series" accent="accent" items={series ?? []} loading={loading.media} error={errors.media} keyOf={(i) => i.seriesKey ?? i.id ?? i.title} />;
}
