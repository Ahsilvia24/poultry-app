import { redirect } from "next/navigation";

type Params = Promise<{ id: string }>;

export default async function NewFarmLitterPage({ params }: { params: Params }) {
  const { id } = await params;
  redirect(`/farms/${id}`);
}
