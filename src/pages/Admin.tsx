import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { ArrowLeft, Loader2, Plus, LogOut, Trash2, Pencil, GripVertical, X, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { supabase, fetchProducts } from "@/lib/catalog";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

// --- Types & Schemas ---
const productSchema = z.object({
  name: z.string().min(1, "Name is required"),
  price: z.any().transform(v => (v === "" ? 0 : Number(v))),
  description: z.string().optional(),
  category: z.string().min(1, "Category is required"),
  brand: z.string().optional(),
  original_price: z.any().transform((v) => (v === "" || v === null || isNaN(Number(v)) ? null : Number(v))),
  offer_price: z.any().transform((v) => (v === "" || v === null || isNaN(Number(v)) ? null : Number(v))),
});

type FormValues = z.infer<typeof productSchema>;

const compressImage = (file: File, maxWidth = 1200, quality = 0.8): Promise<File> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(file);
          return;
        }

        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (blob) {
              const compressedFile = new File([blob], file.name, {
                type: file.type,
                lastModified: Date.now(),
              });
              resolve(compressedFile);
            } else {
              resolve(file);
            }
          },
          file.type,
          quality
        );
      };
      img.onerror = () => resolve(file);
    };
    reader.onerror = () => resolve(file);
  });
};

const Admin = () => {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<any>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  
  // Login State
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Form State
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [existingImages, setExistingImages] = useState<string[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<FileList | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");

  const { data: products, isLoading: isLoadingProducts } = useQuery({
    queryKey: ["products"],
    queryFn: fetchProducts,
    enabled: !!session,
  });

  const { register, handleSubmit, reset, formState: { errors }, control } = useForm<FormValues>({
    resolver: zodResolver(productSchema),
  });

  const uniqueCategories = Array.from(new Set(products?.map(p => p.category).filter(Boolean)));
  const uniqueBrands = Array.from(new Set(products?.map(p => p.brand).filter(Boolean)));

  const filteredProducts = products?.filter(p => {
    const matchesSearch = p.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = filterCategory === "all" || p.category === filterCategory;
    return matchesSearch && matchesCategory;
  });

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setLoadingSession(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) toast.error(error.message);
    else toast.success("Successfully logged in");
    setIsLoggingIn(false);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  const saveProductMutation = useMutation({
    mutationFn: async (data: FormValues) => {
      let finalImages: string[] = [...existingImages];

      // 1. Upload new images if selected and append to finalImages
      if (selectedFiles && selectedFiles.length > 0) {
        for (let i = 0; i < selectedFiles.length; i++) {
          let file = selectedFiles[i];
          
          // Optional Compression
          if (file.type.startsWith("image/")) {
              try {
                  file = await compressImage(file, 1200, 0.8);
              } catch (e) {
                  console.error("Compression failed", e);
              }
          }

          const fileExt = file.name.split('.').pop();
          const fileName = `${Math.random()}.${fileExt}`;
          const filePath = `${fileName}`;

          const { error: uploadError } = await supabase.storage
            .from("product-images")
            .upload(filePath, file);

          if (uploadError) throw new Error(`Upload failed: ${uploadError.message}`);

          const { data: publicUrlData } = supabase.storage
            .from("product-images")
            .getPublicUrl(filePath);

          finalImages.push(publicUrlData.publicUrl);
        }
      }

      const payload: any = {
        name: data.name,
        price: data.price,
        description: data.description || null,
        category: data.category,
        brand: data.brand || null,
        original_price: data.original_price || null,
        offer_price: data.offer_price || null,
        images: finalImages,
        image_url: finalImages.length > 0 ? finalImages[0] : null,
      };

      // 2. Insert or Update into database
      if (editingId) {
        const { error: updateError } = await supabase
          .from("products")
          .update(payload)
          .eq("id", editingId);
        if (updateError) throw new Error(updateError.message);
      } else {
        const { error: insertError } = await supabase
          .from("products")
          .insert(payload);
        if (insertError) throw new Error(insertError.message);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success(editingId ? "Product updated successfully!" : "Product created successfully!");
      reset({
        name: "", price: 0, description: "", category: "", brand: "", original_price: null, offer_price: null
      });
      setSelectedFiles(null);
      setExistingImages([]);
      setIsAdding(false);
      setEditingId(null);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const moveImage = (index: number, direction: number) => {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= existingImages.length) return;
    const items = [...existingImages];
    const [reorderedItem] = items.splice(index, 1);
    items.splice(newIndex, 0, reorderedItem);
    setExistingImages(items);
  };

  const removeExistingImage = (index: number) => {
    setExistingImages((prev) => prev.filter((_, i) => i !== index));
  };

  const onSubmit = (data: FormValues) => {
    if (existingImages.length === 0 && (!selectedFiles || selectedFiles.length === 0)) {
      toast.error("Please provide at least one product image.");
      return;
    }
    saveProductMutation.mutate(data);
  };

  const handleEdit = (p: any) => {
    reset({
      name: p.name,
      price: p.price,
      description: p.description || "",
      category: p.category || "",
      brand: p.brand || "",
      original_price: p.original_price || null,
      offer_price: p.offer_price || null,
    });
    setEditingId(p.id);
    
    // Load existing images correctly, supporting both array or single image fallback
    const images = (p.images && p.images.length > 0) ? [...p.images] : (p.image_url ? [p.image_url] : []);
    setExistingImages(images);
    
    setIsAdding(true);
  };

  const handleAdd = () => {
    reset({
      name: "", price: 0, description: "", category: "", brand: "", original_price: null, offer_price: null
    });
    setEditingId(null);
    setExistingImages([]);
    setIsAdding(true);
  };

  const deleteProductMutation = useMutation({
    mutationFn: async (id: string | number) => {
      const { error } = await supabase.from("products").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success("Product deleted.");
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  if (loadingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center p-8">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  // --- LOGIN SCREEN ---
  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <form onSubmit={handleLogin} className="w-full max-w-sm rounded-2xl bg-card p-6 shadow-elevated">
          <h2 className="mb-6 text-center text-2xl font-bold">Admin Portal</h2>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">Email address</label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div>
              <label className="text-sm font-medium">Password</label>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <Button className="w-full" type="submit" disabled={isLoggingIn}>
              {isLoggingIn && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Sign In
            </Button>
            <Link to="/" className="mt-4 block text-center text-sm text-muted-foreground hover:underline">
              Return to Catalog
            </Link>
          </div>
        </form>
      </div>
    );
  }

  // --- ADMIN DASHBOARD ---
  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-8">
      <header className="mb-8 flex items-center justify-between border-b pb-4">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">Manage your catalog items easily.</p>
        </div>
        <div className="flex items-center gap-4">
          <Link to="/" className="text-sm font-medium hover:underline">View Store</Link>
          <Button variant="outline" size="sm" onClick={handleLogout}>
            <LogOut className="mr-2 h-4 w-4" />
            Logout
          </Button>
        </div>
      </header>

      {isAdding ? (
        <form onSubmit={handleSubmit(onSubmit)} className="mx-auto max-w-2xl rounded-2xl bg-secondary/30 p-6">
          <div className="mb-6 flex items-center justify-between">
            <h2 className="text-xl font-bold">{editingId ? "Edit Product" : "Add New Product"}</h2>
            <Button variant="ghost" onClick={() => { setIsAdding(false); setEditingId(null); }}>Cancel</Button>
          </div>
          
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-4 sm:col-span-2">
              <label className="text-sm font-medium">Product Images</label>
              
              {/* Existing Images Management */}
              {existingImages.length > 0 && (
                <div className="flex flex-wrap gap-3 rounded-lg border border-dashed p-4">
                  {existingImages.map((img, index) => (
                    <div key={index} className="group relative h-28 w-28 overflow-hidden rounded-md border bg-secondary shadow-sm">
                      <img src={img} alt={`Product ${index}`} className="h-full w-full object-cover" />
                      <div className="absolute inset-0 flex items-center justify-center gap-1 bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                        {index > 0 && (
                          <Button type="button" variant="secondary" size="icon" className="h-6 w-6 rounded-full" onClick={() => moveImage(index, -1)}>
                            <ChevronLeft className="h-3 w-3" />
                          </Button>
                        )}
                        <Button type="button" variant="destructive" size="icon" className="h-7 w-7 rounded-full" onClick={() => removeExistingImage(index)}>
                          <X className="h-4 w-4" />
                        </Button>
                        {index < existingImages.length - 1 && (
                          <Button type="button" variant="secondary" size="icon" className="h-6 w-6 rounded-full" onClick={() => moveImage(index, 1)}>
                            <ChevronRight className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                      {index === 0 && <span className="absolute left-1 top-1 rounded bg-primary px-1.5 py-0.5 text-[9px] font-bold text-primary-foreground shadow">MAIN</span>}
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                 <p className="text-xs text-muted-foreground">Upload additional images (optional)</p>
                 <Input 
                   type="file" 
                   accept="image/*" 
                   multiple 
                   onChange={(e) => setSelectedFiles(e.target.files)} 
                   required={existingImages.length === 0}
                 />
              </div>
            </div>
            
            <div className="space-y-2">
              <label className="text-sm font-medium">Product Name</label>
              <Input {...register("name")} />
              {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Selling Price (₹)</label>
              <Input type="number" step="0.01" {...register("price")} />
              {errors.price && <p className="text-xs text-destructive">{errors.price.message}</p>}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Original Price (Optional)</label>
              <Input type="number" step="0.01" {...register("original_price")} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Category</label>
              <Input list="category-options" placeholder="Select or type..." {...register("category")} />
              <datalist id="category-options">
                {uniqueCategories.map(c => <option key={c} value={c} />)}
              </datalist>
              {errors.category && <p className="text-xs text-destructive">{errors.category.message}</p>}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Brand (Optional)</label>
              <Input list="brand-options" placeholder="Select or type..." {...register("brand")} />
              <datalist id="brand-options">
                {uniqueBrands.map(b => <option key={b} value={b} />)}
              </datalist>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <label className="text-sm font-medium">Description</label>
              <Textarea {...register("description")} rows={4} />
            </div>
          </div>
          <div className="mt-8 flex justify-end">
            <Button type="submit" disabled={saveProductMutation.isPending}>
              {saveProductMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editingId ? "Update Product" : "Upload & Save Product"}
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-xl font-bold">Current Products</h2>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Input
                placeholder="Search products..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full sm:w-64"
              />
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 sm:w-48"
              >
                <option value="all">All Categories</option>
                {uniqueCategories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <Button onClick={handleAdd} className="shrink-0">
                <Plus className="mr-2 h-4 w-4" />
                Add
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border">
            {isLoadingProducts ? (
              <div className="p-8"><Skeleton className="h-64" /></div>
            ) : filteredProducts && filteredProducts.length > 0 ? (
              <table className="w-full text-left text-sm">
                <thead className="bg-secondary text-muted-foreground">
                  <tr>
                    <th className="p-3 font-medium">Image</th>
                    <th className="p-3 font-medium">Name</th>
                    <th className="p-3 font-medium">Category</th>
                    <th className="p-3 font-medium">Price</th>
                    <th className="p-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-secondary/40">
                      <td className="p-3">
                        <img 
                          src={p.images && p.images.length > 0 ? p.images[0] : p.image_url} 
                          alt={p.name} 
                          className="h-10 w-10 rounded-md object-cover" 
                        />
                      </td>
                      <td className="p-3 font-medium">{p.name}</td>
                      <td className="p-3">{p.category}</td>
                      <td className="p-3">₹{p.price}</td>
                      <td className="p-3 text-right space-x-2">
                        <Button 
                          variant="outline" 
                          size="icon" 
                          onClick={() => handleEdit(p)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button 
                          variant="destructive" 
                          size="icon" 
                          onClick={() => {
                            if (confirm(`Delete ${p.name}?`)) {
                              deleteProductMutation.mutate(p.id);
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-12 text-center text-muted-foreground">
                <p>No products found in the catalog.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Admin;