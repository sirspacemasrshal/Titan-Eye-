export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      assignment_chair_units: {
        Row: {
          assignment_id: string;
          chair_unit_id: string;
          created_at: string;
          deleted_at: string | null;
          destination_location_id: string;
          dismantled_at: string | null;
          handling: Database["public"]["Enums"]["handling_option"] | null;
          id: string;
          installed_at: string | null;
          notes: string | null;
          origin_location_id: string;
          updated_at: string;
          work: Database["public"]["Enums"]["chair_unit_work"];
        };
        ComputedFields: never;
        Insert: {
          assignment_id: string;
          chair_unit_id: string;
          created_at?: string;
          deleted_at?: string | null;
          destination_location_id: string;
          dismantled_at?: string | null;
          handling?: Database["public"]["Enums"]["handling_option"] | null;
          id?: string;
          installed_at?: string | null;
          notes?: string | null;
          origin_location_id: string;
          updated_at?: string;
          work: Database["public"]["Enums"]["chair_unit_work"];
        };
        Update: {
          assignment_id?: string;
          chair_unit_id?: string;
          created_at?: string;
          deleted_at?: string | null;
          destination_location_id?: string;
          dismantled_at?: string | null;
          handling?: Database["public"]["Enums"]["handling_option"] | null;
          id?: string;
          installed_at?: string | null;
          notes?: string | null;
          origin_location_id?: string;
          updated_at?: string;
          work?: Database["public"]["Enums"]["chair_unit_work"];
        };
        Relationships: [
          {
            foreignKeyName: "assignment_chair_units_assignment_id_fkey";
            columns: ["assignment_id"];
            isOneToOne: false;
            referencedRelation: "assignments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignment_chair_units_chair_unit_id_fkey";
            columns: ["chair_unit_id"];
            isOneToOne: false;
            referencedRelation: "chair_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignment_chair_units_destination_location_id_fkey";
            columns: ["destination_location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignment_chair_units_origin_location_id_fkey";
            columns: ["origin_location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
        ];
      };
      assignment_items: {
        Row: {
          assignment_id: string;
          condition: Database["public"]["Enums"]["item_condition"] | null;
          condition_note: string | null;
          created_at: string;
          deleted_at: string | null;
          destination_location_id: string;
          equipment_id: string;
          handling: Database["public"]["Enums"]["handling_option"];
          id: string;
          instructions: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assignment_id: string;
          condition?: Database["public"]["Enums"]["item_condition"] | null;
          condition_note?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          destination_location_id: string;
          equipment_id: string;
          handling: Database["public"]["Enums"]["handling_option"];
          id?: string;
          instructions?: string | null;
          updated_at?: string;
        };
        Update: {
          assignment_id?: string;
          condition?: Database["public"]["Enums"]["item_condition"] | null;
          condition_note?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          destination_location_id?: string;
          equipment_id?: string;
          handling?: Database["public"]["Enums"]["handling_option"];
          id?: string;
          instructions?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assignment_items_assignment_id_fkey";
            columns: ["assignment_id"];
            isOneToOne: false;
            referencedRelation: "assignments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignment_items_destination_location_id_fkey";
            columns: ["destination_location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignment_items_equipment_id_fkey";
            columns: ["equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["id"];
          },
        ];
      };
      assignment_technicians: {
        Row: {
          assignment_id: string;
          created_at: string;
          deleted_at: string | null;
          id: string;
          profile_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assignment_id: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          profile_id: string;
          updated_at?: string;
        };
        Update: {
          assignment_id?: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          profile_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assignment_technicians_assignment_id_fkey";
            columns: ["assignment_id"];
            isOneToOne: false;
            referencedRelation: "assignments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignment_technicians_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      assignments: {
        Row: {
          completed_at: string | null;
          completed_by: string | null;
          created_at: string;
          created_by: string | null;
          deleted_at: string | null;
          id: string;
          notes: string | null;
          scheduled_date: string | null;
          started_at: string | null;
          started_by: string | null;
          status: Database["public"]["Enums"]["assignment_status"];
          store_location_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          deleted_at?: string | null;
          id?: string;
          notes?: string | null;
          scheduled_date?: string | null;
          started_at?: string | null;
          started_by?: string | null;
          status?: Database["public"]["Enums"]["assignment_status"];
          store_location_id: string;
          updated_at?: string;
        };
        Update: {
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          deleted_at?: string | null;
          id?: string;
          notes?: string | null;
          scheduled_date?: string | null;
          started_at?: string | null;
          started_by?: string | null;
          status?: Database["public"]["Enums"]["assignment_status"];
          store_location_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assignments_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignments_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignments_started_by_fkey";
            columns: ["started_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignments_store_location_id_fkey";
            columns: ["store_location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_log: {
        Row: {
          changed_at: string;
          changed_by: string | null;
          id: string;
          new_data: Json | null;
          old_data: Json | null;
          operation: string;
          row_id: string;
          table_name: string;
        };
        ComputedFields: never;
        Insert: {
          changed_at?: string;
          changed_by?: string | null;
          id?: string;
          new_data?: Json | null;
          old_data?: Json | null;
          operation: string;
          row_id: string;
          table_name: string;
        };
        Update: {
          changed_at?: string;
          changed_by?: string | null;
          id?: string;
          new_data?: Json | null;
          old_data?: Json | null;
          operation?: string;
          row_id?: string;
          table_name?: string;
        };
        Relationships: [];
      };
      catalog_accessories: {
        Row: {
          code: string;
          created_at: string;
          deleted_at: string | null;
          equipment_catalog_id: string;
          id: string;
          name: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          deleted_at?: string | null;
          equipment_catalog_id: string;
          id?: string;
          name: string;
          sort_order: number;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          deleted_at?: string | null;
          equipment_catalog_id?: string;
          id?: string;
          name?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "catalog_accessories_equipment_catalog_id_fkey";
            columns: ["equipment_catalog_id"];
            isOneToOne: false;
            referencedRelation: "equipment_catalog";
            referencedColumns: ["id"];
          },
        ];
      };
      chair_units: {
        Row: {
          brand: Database["public"]["Enums"]["chair_unit_brand"];
          brand_other: string | null;
          created_at: string;
          deleted_at: string | null;
          id: string;
          model: string | null;
          notes: string | null;
          owner: string;
          registered_location_id: string;
          titan_ref_id: string;
          unit_type: Database["public"]["Enums"]["chair_unit_type"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          brand: Database["public"]["Enums"]["chair_unit_brand"];
          brand_other?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          model?: string | null;
          notes?: string | null;
          owner?: string;
          registered_location_id: string;
          titan_ref_id: string;
          unit_type: Database["public"]["Enums"]["chair_unit_type"];
          updated_at?: string;
        };
        Update: {
          brand?: Database["public"]["Enums"]["chair_unit_brand"];
          brand_other?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          model?: string | null;
          notes?: string | null;
          owner?: string;
          registered_location_id?: string;
          titan_ref_id?: string;
          unit_type?: Database["public"]["Enums"]["chair_unit_type"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chair_units_registered_location_id_fkey";
            columns: ["registered_location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
        ];
      };
      component_catalog: {
        Row: {
          code: string;
          created_at: string;
          deleted_at: string | null;
          id: string;
          name: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          name: string;
          sort_order: number;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          name?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      component_checks: {
        Row: {
          assignment_chair_unit_id: string;
          checked_at: string;
          checked_by: string | null;
          component_id: string;
          condition: Database["public"]["Enums"]["item_condition"];
          created_at: string;
          deleted_at: string | null;
          id: string;
          note: string | null;
          phase: Database["public"]["Enums"]["check_phase"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assignment_chair_unit_id: string;
          checked_at?: string;
          checked_by?: string | null;
          component_id: string;
          condition: Database["public"]["Enums"]["item_condition"];
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          note?: string | null;
          phase: Database["public"]["Enums"]["check_phase"];
          updated_at?: string;
        };
        Update: {
          assignment_chair_unit_id?: string;
          checked_at?: string;
          checked_by?: string | null;
          component_id?: string;
          condition?: Database["public"]["Enums"]["item_condition"];
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          note?: string | null;
          phase?: Database["public"]["Enums"]["check_phase"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "component_checks_assignment_chair_unit_id_fkey";
            columns: ["assignment_chair_unit_id"];
            isOneToOne: false;
            referencedRelation: "assignment_chair_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "component_checks_checked_by_fkey";
            columns: ["checked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "component_checks_component_id_fkey";
            columns: ["component_id"];
            isOneToOne: false;
            referencedRelation: "component_catalog";
            referencedColumns: ["id"];
          },
        ];
      };
      equipment: {
        Row: {
          catalog_id: string;
          created_at: string;
          deleted_at: string | null;
          id: string;
          label: string | null;
          notes: string | null;
          owner: string;
          registered_location_id: string;
          updated_at: string;
          variant: string | null;
        };
        ComputedFields: never;
        Insert: {
          catalog_id: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          label?: string | null;
          notes?: string | null;
          owner?: string;
          registered_location_id: string;
          updated_at?: string;
          variant?: string | null;
        };
        Update: {
          catalog_id?: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          label?: string | null;
          notes?: string | null;
          owner?: string;
          registered_location_id?: string;
          updated_at?: string;
          variant?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "equipment_catalog_id_fkey";
            columns: ["catalog_id"];
            isOneToOne: false;
            referencedRelation: "equipment_catalog";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_registered_location_id_fkey";
            columns: ["registered_location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
        ];
      };
      equipment_catalog: {
        Row: {
          category: Database["public"]["Enums"]["equipment_category"];
          code: string;
          created_at: string;
          deleted_at: string | null;
          handled_separately: boolean;
          id: string;
          name: string;
          notes: string | null;
          paired_with_code: string | null;
          sort_order: number;
          updated_at: string;
          variant_options: string[] | null;
        };
        ComputedFields: never;
        Insert: {
          category: Database["public"]["Enums"]["equipment_category"];
          code: string;
          created_at?: string;
          deleted_at?: string | null;
          handled_separately?: boolean;
          id?: string;
          name: string;
          notes?: string | null;
          paired_with_code?: string | null;
          sort_order: number;
          updated_at?: string;
          variant_options?: string[] | null;
        };
        Update: {
          category?: Database["public"]["Enums"]["equipment_category"];
          code?: string;
          created_at?: string;
          deleted_at?: string | null;
          handled_separately?: boolean;
          id?: string;
          name?: string;
          notes?: string | null;
          paired_with_code?: string | null;
          sort_order?: number;
          updated_at?: string;
          variant_options?: string[] | null;
        };
        Relationships: [];
      };
      handover_lines: {
        Row: {
          chair_unit_id: string | null;
          component_id: string | null;
          condition: Database["public"]["Enums"]["item_condition"];
          created_at: string;
          deleted_at: string | null;
          equipment_id: string | null;
          handover_id: string;
          id: string;
          line_type: Database["public"]["Enums"]["handover_line_type"];
          note: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          chair_unit_id?: string | null;
          component_id?: string | null;
          condition: Database["public"]["Enums"]["item_condition"];
          created_at?: string;
          deleted_at?: string | null;
          equipment_id?: string | null;
          handover_id: string;
          id?: string;
          line_type: Database["public"]["Enums"]["handover_line_type"];
          note?: string | null;
          updated_at?: string;
        };
        Update: {
          chair_unit_id?: string | null;
          component_id?: string | null;
          condition?: Database["public"]["Enums"]["item_condition"];
          created_at?: string;
          deleted_at?: string | null;
          equipment_id?: string | null;
          handover_id?: string;
          id?: string;
          line_type?: Database["public"]["Enums"]["handover_line_type"];
          note?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "handover_lines_chair_unit_id_fkey";
            columns: ["chair_unit_id"];
            isOneToOne: false;
            referencedRelation: "chair_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "handover_lines_component_id_fkey";
            columns: ["component_id"];
            isOneToOne: false;
            referencedRelation: "component_catalog";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "handover_lines_equipment_id_fkey";
            columns: ["equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "handover_lines_handover_id_fkey";
            columns: ["handover_id"];
            isOneToOne: false;
            referencedRelation: "current_custody";
            referencedColumns: ["handover_id"];
          },
          {
            foreignKeyName: "handover_lines_handover_id_fkey";
            columns: ["handover_id"];
            isOneToOne: false;
            referencedRelation: "handovers";
            referencedColumns: ["id"];
          },
        ];
      };
      handovers: {
        Row: {
          assignment_id: string;
          created_at: string;
          deleted_at: string | null;
          from_location_id: string;
          giver_name: string;
          giver_party: Database["public"]["Enums"]["handover_party"];
          giver_profile_id: string | null;
          giver_signature_path: string | null;
          giver_stamp_path: string | null;
          handed_over_at: string;
          id: string;
          notes: string | null;
          receiver_name: string;
          receiver_party: Database["public"]["Enums"]["handover_party"];
          receiver_profile_id: string | null;
          receiver_signature_path: string | null;
          receiver_stamp_path: string | null;
          to_location_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assignment_id: string;
          created_at?: string;
          deleted_at?: string | null;
          from_location_id: string;
          giver_name: string;
          giver_party: Database["public"]["Enums"]["handover_party"];
          giver_profile_id?: string | null;
          giver_signature_path?: string | null;
          giver_stamp_path?: string | null;
          handed_over_at?: string;
          id?: string;
          notes?: string | null;
          receiver_name: string;
          receiver_party: Database["public"]["Enums"]["handover_party"];
          receiver_profile_id?: string | null;
          receiver_signature_path?: string | null;
          receiver_stamp_path?: string | null;
          to_location_id: string;
          updated_at?: string;
        };
        Update: {
          assignment_id?: string;
          created_at?: string;
          deleted_at?: string | null;
          from_location_id?: string;
          giver_name?: string;
          giver_party?: Database["public"]["Enums"]["handover_party"];
          giver_profile_id?: string | null;
          giver_signature_path?: string | null;
          giver_stamp_path?: string | null;
          handed_over_at?: string;
          id?: string;
          notes?: string | null;
          receiver_name?: string;
          receiver_party?: Database["public"]["Enums"]["handover_party"];
          receiver_profile_id?: string | null;
          receiver_signature_path?: string | null;
          receiver_stamp_path?: string | null;
          to_location_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "handovers_assignment_id_fkey";
            columns: ["assignment_id"];
            isOneToOne: false;
            referencedRelation: "assignments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "handovers_from_location_id_fkey";
            columns: ["from_location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "handovers_giver_profile_id_fkey";
            columns: ["giver_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "handovers_receiver_profile_id_fkey";
            columns: ["receiver_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "handovers_to_location_id_fkey";
            columns: ["to_location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
        ];
      };
      item_accessory_checks: {
        Row: {
          accessory_id: string;
          assignment_item_id: string;
          condition: Database["public"]["Enums"]["item_condition"];
          created_at: string;
          deleted_at: string | null;
          id: string;
          note: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accessory_id: string;
          assignment_item_id: string;
          condition: Database["public"]["Enums"]["item_condition"];
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          note?: string | null;
          updated_at?: string;
        };
        Update: {
          accessory_id?: string;
          assignment_item_id?: string;
          condition?: Database["public"]["Enums"]["item_condition"];
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          note?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "item_accessory_checks_accessory_id_fkey";
            columns: ["accessory_id"];
            isOneToOne: false;
            referencedRelation: "catalog_accessories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "item_accessory_checks_assignment_item_id_fkey";
            columns: ["assignment_item_id"];
            isOneToOne: false;
            referencedRelation: "assignment_items";
            referencedColumns: ["id"];
          },
        ];
      };
      locations: {
        Row: {
          address: string | null;
          city: string | null;
          contact_name: string | null;
          contact_phone: string | null;
          created_at: string;
          deleted_at: string | null;
          id: string;
          name: string;
          store_code: string | null;
          type: Database["public"]["Enums"]["location_type"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          city?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          name: string;
          store_code?: string | null;
          type: Database["public"]["Enums"]["location_type"];
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          city?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          name?: string;
          store_code?: string | null;
          type?: Database["public"]["Enums"]["location_type"];
          updated_at?: string;
        };
        Relationships: [];
      };
      photos: {
        Row: {
          assignment_item_id: string | null;
          caption: string | null;
          component_check_id: string | null;
          created_at: string;
          deleted_at: string | null;
          handover_id: string | null;
          id: string;
          storage_path: string;
          taken_at: string;
          taken_by: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assignment_item_id?: string | null;
          caption?: string | null;
          component_check_id?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          handover_id?: string | null;
          id?: string;
          storage_path: string;
          taken_at?: string;
          taken_by?: string | null;
          updated_at?: string;
        };
        Update: {
          assignment_item_id?: string | null;
          caption?: string | null;
          component_check_id?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          handover_id?: string | null;
          id?: string;
          storage_path?: string;
          taken_at?: string;
          taken_by?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "photos_assignment_item_id_fkey";
            columns: ["assignment_item_id"];
            isOneToOne: false;
            referencedRelation: "assignment_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "photos_component_check_id_fkey";
            columns: ["component_check_id"];
            isOneToOne: false;
            referencedRelation: "component_checks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "photos_handover_id_fkey";
            columns: ["handover_id"];
            isOneToOne: false;
            referencedRelation: "current_custody";
            referencedColumns: ["handover_id"];
          },
          {
            foreignKeyName: "photos_handover_id_fkey";
            columns: ["handover_id"];
            isOneToOne: false;
            referencedRelation: "handovers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "photos_taken_by_fkey";
            columns: ["taken_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          deleted_at: string | null;
          full_name: string;
          id: string;
          phone: string | null;
          role: Database["public"]["Enums"]["user_role"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deleted_at?: string | null;
          full_name: string;
          id: string;
          phone?: string | null;
          role?: Database["public"]["Enums"]["user_role"];
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          deleted_at?: string | null;
          full_name?: string;
          id?: string;
          phone?: string | null;
          role?: Database["public"]["Enums"]["user_role"];
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      current_custody: {
        Row: {
          asset_id: string | null;
          asset_name: string | null;
          asset_ref: string | null;
          asset_type: string | null;
          assignment_id: string | null;
          category: Database["public"]["Enums"]["equipment_category"] | null;
          condition_at_handover:
            Database["public"]["Enums"]["item_condition"] | null;
          custodian_name: string | null;
          custodian_party: Database["public"]["Enums"]["handover_party"] | null;
          custodian_profile_id: string | null;
          handover_id: string | null;
          location_id: string | null;
          location_name: string;
          location_type: Database["public"]["Enums"]["location_type"];
          owner: string | null;
          since: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "handovers_assignment_id_fkey";
            columns: ["assignment_id"];
            isOneToOne: false;
            referencedRelation: "assignments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "handovers_receiver_profile_id_fkey";
            columns: ["custodian_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Functions: {
      check_handling_destination: {
        Args: {
          p_assignment_id: string;
          p_destination_id: string;
          p_handling: Database["public"]["Enums"]["handling_option"];
        };
        Returns: undefined;
      };
    };
    Enums: {
      assignment_status: "draft" | "in_progress" | "completed" | "cancelled";
      chair_unit_brand: "apasamy" | "plantech" | "other";
      chair_unit_type: "doctor" | "optical";
      chair_unit_work: "install" | "dismantle" | "both";
      check_phase: "after_dismantling" | "before_installation";
      equipment_category: "optical_item" | "lab_fitting";
      handling_option:
        | "transport"
        | "company_storage"
        | "packed_at_store"
        | "leave_with_store_staff";
      handover_line_type: "chair_unit" | "component" | "equipment";
      handover_party: "company" | "titan_eye" | "other";
      item_condition: "present" | "missing" | "damaged";
      location_type:
        "titan_store" | "company_office" | "company_vehicle" | "other";
      user_role: "management" | "technician";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      assignment_status: ["draft", "in_progress", "completed", "cancelled"],
      chair_unit_brand: ["apasamy", "plantech", "other"],
      chair_unit_type: ["doctor", "optical"],
      chair_unit_work: ["install", "dismantle", "both"],
      check_phase: ["after_dismantling", "before_installation"],
      equipment_category: ["optical_item", "lab_fitting"],
      handling_option: [
        "transport",
        "company_storage",
        "packed_at_store",
        "leave_with_store_staff",
      ],
      handover_line_type: ["chair_unit", "component", "equipment"],
      handover_party: ["company", "titan_eye", "other"],
      item_condition: ["present", "missing", "damaged"],
      location_type: [
        "titan_store",
        "company_office",
        "company_vehicle",
        "other",
      ],
      user_role: ["management", "technician"],
    },
  },
} as const;
