import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database";

export const PROFILE_UPDATED_EVENT = "kshoocky:profile-updated";

type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];
type ProfilePreview = Pick<ProfileRow, "full_name" | "phone_number">;

function readMetadataString(
  metadata: Record<string, unknown> | undefined,
  keys: string[],
): string {
  if (!metadata) return "";
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

export function extractUserMetadataProfile(user: User): {
  fullName: string;
  phoneNumber: string;
} {
  const metadata = (user.user_metadata ?? undefined) as
    | Record<string, unknown>
    | undefined;
  return {
    fullName: readMetadataString(metadata, ["full_name", "name"]),
    phoneNumber: readMetadataString(metadata, ["phone_number", "phone"]),
  };
}

export async function syncUserProfileFromMetadata<
  T extends ProfilePreview,
>(
  supabase: SupabaseClient<Database>,
  user: User,
  existingProfile: T | null,
): Promise<{
  fullName: string;
  phoneNumber: string;
  didSync: boolean;
}> {
  const existingName = existingProfile?.full_name?.trim() ?? "";
  const existingPhone = existingProfile?.phone_number?.trim() ?? "";
  const meta = extractUserMetadataProfile(user);

  const nextFullName = existingName || meta.fullName;
  const nextPhoneNumber = existingPhone || meta.phoneNumber;

  const needsNameSync = !existingName && Boolean(meta.fullName);
  const needsPhoneSync = !existingPhone && Boolean(meta.phoneNumber);

  if (!needsNameSync && !needsPhoneSync) {
    return {
      fullName: nextFullName,
      phoneNumber: nextPhoneNumber,
      didSync: false,
    };
  }

  try {
    if (existingProfile) {
      const patch: Database["public"]["Tables"]["profiles"]["Update"] = {};
      if (needsNameSync) patch.full_name = meta.fullName;
      if (needsPhoneSync) patch.phone_number = meta.phoneNumber;

      const { error } = await supabase
        .from("profiles")
        .update(patch)
        .eq("id", user.id);

      return {
        fullName: nextFullName,
        phoneNumber: nextPhoneNumber,
        didSync: !error,
      };
    }

    const { error } = await supabase.from("profiles").insert({
      id: user.id,
      full_name: nextFullName || null,
      phone_number: nextPhoneNumber || null,
      avatar_url: "",
    });

    return {
      fullName: nextFullName,
      phoneNumber: nextPhoneNumber,
      didSync: !error,
    };
  } catch {
    return {
      fullName: nextFullName,
      phoneNumber: nextPhoneNumber,
      didSync: false,
    };
  }
}
