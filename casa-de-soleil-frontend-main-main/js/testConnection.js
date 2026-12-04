import { supabase } from './supabaseClient.js';

async function testConnection() {
    const { data, error } = await supabase
        .from('tbl_roles')
        .select('role_id, role_name');

    if (error) {
        console.error('SUPABASE CONNECTION FAILED:', error);
        return;
    }

    console.log('SUPABASE CONNECTED SUCCESSFULLY!');
    console.table(data);
}

testConnection();