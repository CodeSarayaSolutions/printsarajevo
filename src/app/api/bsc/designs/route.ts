import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'
import { parseUuidOrNull } from '@/editors/bsc/lib/utils'

// Possession of this random code grants access to the saved design.
function generateDesignCode(): string {
  return crypto.randomUUID().replaceAll('-', '').toUpperCase()
}

// GET - Retrieve a design by code or session
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  
  const code = searchParams.get('code')
  const sessionId = searchParams.get('session')
  
  try {
    const supabase = createSupabaseAdmin()
    if (code) {
      // Fetch design by code
      const { data, error } = await supabase
        .from('bsc_designs')
        .select('*')
        .eq('session_id', code)
        .gt('expires_at', new Date().toISOString())
        .single()
      
      if (error) throw error
      
      return NextResponse.json({ success: true, design: data })
    }
    
    if (sessionId) {
      // Fetch all designs for a session
      const { data, error } = await supabase
        .from('bsc_designs')
        .select('*')
        .eq('session_id', sessionId)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
      
      if (error) throw error
      
      return NextResponse.json({ success: true, designs: data })
    }
    
    return NextResponse.json({ success: false, error: 'Missing code or session' }, { status: 400 })
  } catch (error) {
    console.error('Design fetch error:', error)
    return NextResponse.json({ success: false, error: 'Design not found' }, { status: 404 })
  }
}

// POST - Save a new design
export async function POST(request: NextRequest) {
  
  try {
    const supabase = createSupabaseAdmin()
    const body = await request.json()
    const { productId, designData, previewUrl, productName } = body
    
    const designCode = generateDesignCode()
    const resolvedProductId = parseUuidOrNull(productId)

    const { data, error } = await supabase
      .from('bsc_designs')
      .insert({
        session_id: designCode, // Using session_id to store the unique code
        product_id: resolvedProductId,
        name: productName || 'Personalizirani proizvod',
        design_data: designData,
        preview_url: previewUrl || null,
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(), // 30 days
      })
      .select()
      .single()
    
    if (error) throw error
    
    return NextResponse.json({ 
      success: true, 
      design: data,
      code: designCode 
    })
  } catch (error) {
    console.error('Design save error:', error)
    return NextResponse.json({ success: false, error: 'Failed to save design' }, { status: 500 })
  }
}

// PATCH - Update an existing design
export async function PATCH(request: NextRequest) {
  
  try {
    const supabase = createSupabaseAdmin()
    const body = await request.json()
    const { code, designData, previewUrl } = body
    
    if (!code) {
      return NextResponse.json({ success: false, error: 'Missing design code' }, { status: 400 })
    }
    
    const { data, error } = await supabase
      .from('bsc_designs')
      .update({
        design_data: designData,
        preview_url: previewUrl || null,
        updated_at: new Date().toISOString(),
      })
      .eq('session_id', code)
      .gt('expires_at', new Date().toISOString())
      .select()
      .single()
    
    if (error) throw error
    
    return NextResponse.json({ success: true, design: data })
  } catch (error) {
    console.error('Design update error:', error)
    return NextResponse.json({ success: false, error: 'Failed to update design' }, { status: 500 })
  }
}
