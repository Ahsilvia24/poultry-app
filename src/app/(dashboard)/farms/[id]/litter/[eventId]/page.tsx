import { redirect } from "next/navigation";

type Params = Promise<{ id: string; eventId: string }>;

export default async function EditFarmLitterPage({ params }: { params: Params }) {
  const { id } = await params;
  redirect(`/farms/${id}`);
}
