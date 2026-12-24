import { useParams } from "react-router-dom";
import CategoryDetailsPage from "@/modules/category/pages/CategoryDetailsPage";

export default function CategoryDetailsRoutePage() {
  const { id } = useParams();
  return <CategoryDetailsPage id={id ?? ""} />;
}
