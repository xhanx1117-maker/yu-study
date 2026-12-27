import UIKit
import PencilKit

extension InkCodec {
    // Encode the visible stroke list, not the mutable edit history of a canvas.
    // An empty page is an explicit member of the transaction in either direction.
    static func batchPage(_ state:InkStack,page:Int,size:CGSize,reverse:Bool,remaining:Int) throws ->InkPage {
        func rejected(_ reason:String)->StudyError {
            let step=reverse ? "복원":"편집"
            return StudyError("\(page)쪽 \(step) 전 \(reason) 확인에 실패해 이번 편집을 적용하지 않았어요.")
        }
        let strokes=state.drawing.strokes
        guard strokes.count<=30000,state.tags.keys.allSatisfy({strokes.indices.contains($0)}) else {
            throw rejected("획과 레이어")
        }
        if strokes.isEmpty {
            return InkPage(page:page,strokes:[],pencilKit:"")
        }
        guard size.width.isFinite,size.height.isFinite,size.width>0,size.height>0,
              strokes.allSatisfy({!$0.path.isEmpty}) else {throw rejected("필기 경로")}

        // Keep native masks, transforms, nib and pressure. Read back the actual
        // archive before allowing a destructive edit to depend on it for undo.
        let snapshot=PKDrawing(strokes:strokes)
        let data=snapshot.dataRepresentation()
        guard !data.isEmpty else {throw rejected("필기 원본")}
        guard data.count<=remaining/4*3 else {
            throw StudyError("용량이 커서 이번 편집을 적용하지 않았어요. 선택 범위를 줄여 주세요.")
        }
        guard let restored=try? PKDrawing(data:data),restored.strokes.count==strokes.count else {
            throw rejected("필기 원본 복원")
        }
        // Project the supplied geometry, before any rounding on archive readback.
        let lines=lines(snapshot,size:size)
        guard !lines.isEmpty,lines.count<=30000 else {throw rejected("필기 선분")}
        let pk=data.base64EncodedString()
        guard !pk.isEmpty else {throw rejected("필기 원본")}
        return InkPage(page:page,strokes:lines,pencilKit:pk,inkStack:state.rows)
    }
}
