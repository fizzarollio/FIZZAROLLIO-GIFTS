export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return res.status(503).json({ error: "Catalog is not configured" });
  try {
    const response = await fetch(url + "/rest/v1/gifts?select=slug,name,rarity,description,image_path,sort_order&is_visible=eq.true&order=sort_order.asc", {
      headers: { apikey: key, Authorization: "Bearer " + key }
    });
    if (!response.ok) return res.status(502).json({ error: "Catalog request failed" });
    return res.status(200).json({ gifts: await response.json() });
  } catch {
    return res.status(500).json({ error: "Internal server error" });
  }
}
