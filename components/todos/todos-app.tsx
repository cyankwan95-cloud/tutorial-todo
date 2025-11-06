"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Plus,
  Trash2,
  CheckCircle2,
  Circle,
  Search,
  Filter,
  MoreVertical,
  Image as ImageIcon,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { hasEnvVars } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";

type Todo = {
  id: string;
  title: string;
  completed: boolean;
  imageUrl?: string[];
  uploadingImages?: boolean;
  imageUploadProgress?: number;
  createdAt: number;
};

type FilterMode = "all" | "active" | "completed";

export default function TodosApp() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [title, setTitle] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [isSyncing, setIsSyncing] = useState(false);
  const [isAuthed, setIsAuthed] = useState(false);
  const [pendingImages, setPendingImages] = useState<File[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);
  const LOCAL_KEY = "todos_local";

  // Load from Supabase when available and user is logged in; otherwise keep local state
  useEffect(() => {
    // Hydrate from local storage first (offline / pre-auth)
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Todo[];
        if (Array.isArray(parsed)) setTodos(parsed);
      }
    } catch {}
    if (!hasEnvVars) return;
    const supabase = createClient();
    let isMounted = true;

    async function load() {
      setIsSyncing(true);
      const { data: sessionData } = await supabase.auth.getSession();
      const authed = Boolean(sessionData.session);
      if (isMounted) setIsAuthed(authed);
      if (!authed) {
        setIsSyncing(false);
        return;
      }
      // Merge local todos to cloud on login (dedupe by id)
      try {
        const raw = localStorage.getItem(LOCAL_KEY);
        const localTodos: Todo[] = raw ? JSON.parse(raw) : [];
        if (Array.isArray(localTodos) && localTodos.length > 0) {
          const { data: serverRows } = await supabase.from("todos").select("id");
          const serverIds = new Set((serverRows || []).map((r: any) => String(r.id)));
          const toInsert = localTodos.filter((t) => !serverIds.has(String(t.id)));
          if (toInsert.length > 0) {
            await supabase
              .from("todos")
              .insert(
                toInsert.map((t) => ({
                  id: t.id,
                  title: t.title,
                  completed: t.completed,
                  image_url: t.imageUrl || null,
                })),
              );
          }
          localStorage.removeItem(LOCAL_KEY);
        }
      } catch {}
      const { data, error } = await supabase
        .from("todos")
        .select("id, title, completed, image_url, created_at")
        .order("created_at", { ascending: false });
      if (!isMounted) return;
      if (!error && data) {
        setTodos(
          data.map((row) => ({
            id: String(row.id),
            title: row.title as string,
            completed: Boolean(row.completed),
            imageUrl: Array.isArray(row.image_url) ? row.image_url : undefined,
            createdAt: new Date(row.created_at as string).getTime(),
          })),
        );
      }
      setIsSyncing(false);
    }

    load();

    // listen to auth state to refresh list upon login/logout
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (isMounted) setIsAuthed(Boolean(session));
      load();
    });

    return () => {
      isMounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Persist to local storage when not authenticated or Supabase not configured
  useEffect(() => {
    if (!hasEnvVars || !isAuthed) {
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(todos));
      } catch {}
    }
  }, [todos, isAuthed]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let next = todos;
    if (filter === "active") next = next.filter((t) => !t.completed);
    if (filter === "completed") next = next.filter((t) => t.completed);
    if (q) next = next.filter((t) => t.title.toLowerCase().includes(q));
    return next;
  }, [todos, query, filter]);

  const activeCount = useMemo(
    () => todos.filter((t) => !t.completed).length,
    [todos],
  );

  async function uploadImagesInBackground(
    userId: string,
    todoId: string,
    files: File[],
  ) {
    if (!hasEnvVars || files.length === 0) return;
    const supabase = createClient();
    const uploadedUrls: string[] = [];
    let completed = 0;

    try {
      for (const file of files) {
        const fileExt = file.name.split(".").pop();
        const fileName = `${todoId}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${fileExt}`;
        const filePath = `${userId}/${fileName}`;

        const { data, error } = await supabase.storage
          .from("my-todo")
          .upload(filePath, file);

        if (!error && data) {
          const { data: urlData } = supabase.storage
            .from("my-todo")
            .getPublicUrl(filePath);
          if (urlData?.publicUrl) uploadedUrls.push(urlData.publicUrl);
        }

        completed++;
        const progress = Math.round((completed / files.length) * 100);
        setTodos((prev) =>
          prev.map((t) =>
            t.id === todoId ? { ...t, imageUploadProgress: progress } : t,
          ),
        );
      }

      // Update todo with uploaded URLs
      if (uploadedUrls.length > 0) {
        await supabase
          .from("todos")
          .update({ image_url: uploadedUrls })
          .eq("id", todoId);

        setTodos((prev) =>
          prev.map((t) =>
            t.id === todoId
              ? {
                  ...t,
                  imageUrl: uploadedUrls,
                  uploadingImages: false,
                  imageUploadProgress: undefined,
                }
              : t,
          ),
        );
      } else {
        // Upload failed but keep the todo
        setTodos((prev) =>
          prev.map((t) =>
            t.id === todoId
              ? { ...t, uploadingImages: false, imageUploadProgress: undefined }
              : t,
          ),
        );
      }
    } catch (error) {
      console.error("Failed to upload images:", error);
      setTodos((prev) =>
        prev.map((t) =>
          t.id === todoId
            ? { ...t, uploadingImages: false, imageUploadProgress: undefined }
            : t,
        ),
      );
    }
  }

  async function addTodo() {
    const trimmed = title.trim();
    if (!trimmed) return;
    if (pendingImages.length > 2) {
      alert("最多只能上传2个附件");
      return;
    }

    const next: Todo = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      title: trimmed,
      completed: false,
      createdAt: Date.now(),
      uploadingImages: pendingImages.length > 0,
      imageUploadProgress: 0,
    };

    // Immediately add to list
    setTodos((prev) => [next, ...prev]);
    setTitle("");

    // Save to database (text only first)
    if (hasEnvVars) {
      const supabase = createClient();
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        await supabase.from("todos").insert({
          id: next.id,
          title: next.title,
          completed: next.completed,
          image_url: null,
        });

        // Upload images in background if any
        if (pendingImages.length > 0) {
          const imagesToUpload = [...pendingImages];
          setPendingImages([]);
          uploadImagesInBackground(sessionData.session.user.id, next.id, imagesToUpload);
        }
      }
    } else {
      setPendingImages([]);
    }
  }

  async function toggleTodo(id: string) {
    setTodos((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)),
    );
    if (hasEnvVars) {
      const supabase = createClient();
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) return;
      const target = todos.find((t) => t.id === id);
      if (target) {
        await supabase
          .from("todos")
          .update({ completed: !target.completed })
          .eq("id", id);
      }
    }
  }

  async function removeTodo(id: string) {
    setTodos((prev) => prev.filter((t) => t.id !== id));
    if (hasEnvVars) {
      const supabase = createClient();
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) return;
      await supabase.from("todos").delete().eq("id", id);
    }
  }

  async function clearCompleted() {
    setTodos((prev) => prev.filter((t) => !t.completed));
    if (hasEnvVars) {
      const supabase = createClient();
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) return;
      await supabase.from("todos").delete().eq("completed", true);
    }
  }

  async function markAllCompleted() {
    setTodos((prev) => prev.map((t) => ({ ...t, completed: true })));
    if (hasEnvVars) {
      const supabase = createClient();
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) return;
      await supabase.from("todos").update({ completed: true }).neq("completed", true);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground/90">
          Tasks
        </h1>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={markAllCompleted} className="text-foreground/70 hover:text-foreground">
            <CheckCircle2 className="mr-2 h-4 w-4" /> Mark all done
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-foreground/70">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={clearCompleted}>
                <Trash2 className="mr-2 h-4 w-4" /> Clear completed
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Card className="p-4 border-foreground/10 bg-background/60 backdrop-blur">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-foreground/40" />
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addTodo();
                }}
                placeholder={"Add a new task…"}
                className="pl-9 h-10 border-foreground/15 focus-visible:ring-foreground/30"
              />
            </div>
            <Button onClick={addTodo} className="h-10" disabled={uploadingImages}>
              <Plus className="mr-2 h-4 w-4" /> Add
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-foreground/70 cursor-pointer">
              <ImageIcon className="h-4 w-4" />
              <span>Add images ({pendingImages.length}/2)</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  const remaining = 2 - pendingImages.length;
                  const toAdd = files.slice(0, remaining);
                  setPendingImages((prev) => [...prev, ...toAdd]);
                }}
                disabled={pendingImages.length >= 2 || uploadingImages}
              />
            </label>
            {pendingImages.length > 0 && (
              <div className="flex gap-1 flex-1">
                {pendingImages.map((file, idx) => (
                  <div key={idx} className="relative group">
                    <img
                      src={URL.createObjectURL(file)}
                      alt={`Preview ${idx + 1}`}
                      className="h-10 w-10 rounded object-cover border border-foreground/10"
                    />
                    <button
                      onClick={() =>
                        setPendingImages((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-md bg-muted p-1">
            <Filter className="h-4 w-4 text-foreground/40 ml-2 mr-1" />
            <Segmented value={filter} onChange={setFilter} />
          </div>
          <div className="relative min-w-[220px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-foreground/40" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tasks"
              className="pl-9 h-9 border-foreground/15 focus-visible:ring-foreground/30"
            />
          </div>
        </div>

        <div className="mt-4 divide-y divide-foreground/10">
          {filtered.length === 0 ? (
            <div className="text-sm text-foreground/50 flex items-center justify-center py-12">
              Stay calm. Add your first task.
            </div>
          ) : (
            filtered.map((t) => (
              <TodoRow
                key={t.id}
                todo={t}
                onToggle={toggleTodo}
                onRemove={removeTodo}
                isAuthed={isAuthed}
              />
            ))
          )}
        </div>

        <div className="mt-4 flex items-center justify-between text-xs text-foreground/60">
          <span>{activeCount} items left {isSyncing ? "• syncing…" : ""}</span>
          <Button variant="ghost" size="sm" onClick={clearCompleted} className="h-7 px-2 text-foreground/70">
            <Trash2 className="mr-2 h-3.5 w-3.5" /> Clear completed
          </Button>
        </div>
      </Card>
    </div>
  );
}

function Segmented({
  value,
  onChange,
}: {
  value: FilterMode;
  onChange: (v: FilterMode) => void;
}) {
  const items: { label: string; value: FilterMode }[] = [
    { label: "All", value: "all" },
    { label: "Active", value: "active" },
    { label: "Completed", value: "completed" },
  ];
  return (
    <div className="flex items-center gap-1 p-1 rounded-md">
      {items.map((it) => (
        <Button
          key={it.value}
          size="sm"
          variant={value === it.value ? "default" : "ghost"}
          className={
            value === it.value
              ? "h-7 px-3 bg-foreground/90 text-background hover:bg-foreground"
              : "h-7 px-3 text-foreground/70"
          }
          onClick={() => onChange(it.value)}
        >
          {it.label}
        </Button>
      ))}
    </div>
  );
}

function TodoRow({
  todo,
  onToggle,
  onRemove,
  isAuthed,
}: {
  todo: Todo;
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
  isAuthed: boolean;
}) {
  const [uploading, setUploading] = useState(false);
  const [localImages, setLocalImages] = useState<string[]>(todo.imageUrl || []);

  // Sync localImages when todo.imageUrl changes
  useEffect(() => {
    setLocalImages(todo.imageUrl || []);
  }, [todo.imageUrl]);

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!isAuthed || !hasEnvVars) return;
    const files = Array.from(e.target.files || []);
    const remaining = 2 - localImages.length;
    const toAdd = files.slice(0, remaining);
    if (toAdd.length === 0) return;

    setUploading(true);
    const supabase = createClient();
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      setUploading(false);
      return;
    }

    const uploadedUrls: string[] = [];
    for (const file of toAdd) {
      const fileExt = file.name.split(".").pop();
      const fileName = `${todo.id}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${fileExt}`;
      const filePath = `${sessionData.session.user.id}/${fileName}`;

      const { data, error } = await supabase.storage
        .from("my-todo")
        .upload(filePath, file);

      if (!error && data) {
        const { data: urlData } = supabase.storage
          .from("my-todo")
          .getPublicUrl(filePath);
        if (urlData?.publicUrl) uploadedUrls.push(urlData.publicUrl);
      }
    }

    const newImageUrls = [...localImages, ...uploadedUrls];
    setLocalImages(newImageUrls);

    await supabase
      .from("todos")
      .update({ image_url: newImageUrls.length > 0 ? newImageUrls : null })
      .eq("id", todo.id);

    setUploading(false);
  }

  async function removeImage(idx: number) {
    if (!isAuthed || !hasEnvVars) return;
    const newImages = localImages.filter((_, i) => i !== idx);
    setLocalImages(newImages);

    const supabase = createClient();
    await supabase
      .from("todos")
      .update({ image_url: newImages.length > 0 ? newImages : null })
      .eq("id", todo.id);
  }

  return (
    <div className="py-3">
      <div className="flex items-center gap-3">
        <Checkbox
          checked={todo.completed}
          onCheckedChange={() => onToggle(todo.id)}
          className="data-[state=checked]:bg-foreground data-[state=checked]:border-foreground"
        />
        <div className="flex-1 text-sm text-foreground/90">
          <span
            className={
              todo.completed ? "line-through text-foreground/40" : undefined
            }
          >
            {todo.title}
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onRemove(todo.id)}
          className="h-8 w-8 text-foreground/60"
        >
          {todo.completed ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <Circle className="h-4 w-4" />
          )}
        </Button>
      </div>
      {(localImages.length > 0 || todo.uploadingImages || (isAuthed && hasEnvVars)) && (
        <div className="ml-8 mt-2 flex items-center gap-2">
          {localImages.map((url, idx) => (
            <div key={idx} className="relative group">
              <img
                src={url}
                alt={`Attachment ${idx + 1}`}
                className="h-16 w-16 rounded object-cover border border-foreground/10"
              />
              {isAuthed && (
                <button
                  onClick={() => removeImage(idx)}
                  className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
          {todo.uploadingImages && (
            <div className="flex flex-col items-center justify-center h-16 w-16 rounded border border-foreground/20 bg-muted">
              <div className="text-xs text-foreground/60">{todo.imageUploadProgress || 0}%</div>
              <div className="w-12 h-1 bg-foreground/10 rounded-full mt-1 overflow-hidden">
                <div
                  className="h-full bg-foreground/60 transition-all duration-300"
                  style={{ width: `${todo.imageUploadProgress || 0}%` }}
                />
              </div>
            </div>
          )}
          {isAuthed && hasEnvVars && localImages.length < 2 && !todo.uploadingImages && (
            <label className="flex items-center justify-center h-16 w-16 rounded border border-dashed border-foreground/30 cursor-pointer hover:border-foreground/50 transition-colors">
              <ImageIcon className="h-4 w-4 text-foreground/50" />
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={handleImageUpload}
                disabled={uploading || localImages.length >= 2}
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
}


