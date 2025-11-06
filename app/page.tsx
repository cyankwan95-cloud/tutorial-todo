import TodosApp from "@/components/todos/todos-app";

export default function Home() {
  return (
    <div className="flex-1 w-full flex flex-col gap-12">
      <TodosApp />
    </div>
  );
}
