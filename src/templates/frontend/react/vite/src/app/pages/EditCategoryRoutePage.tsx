import { useParams } from "react-router-dom";
import EditCategoryPage from "@/modules/category/pages/EditCategoryPage";

export default function EditCategoryRoutePage() {
  const { id } = useParams();
  return <EditCategoryPage id={id ?? ""} />;
}
